// Connector Camera — source Media Foundation pour caméra virtuelle Windows 11 (MFCreateVirtualCamera).
// Chargée par le service « Windows Camera Frame Server ».
//
// Objets COM :
//   Activator   (IMFActivate)        : objet enregistré sous le CLSID ; crée la MediaSource.
//   MediaSource (IMFMediaSourceEx)   : une seule sortie vidéo.
//   MediaStream (IMFMediaStream2)    : fournit les images NV12 à 30 i/s (mire de test pour la Preuve A).

#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <ks.h>
#include <ksproxy.h>
#include <ksmedia.h>
#include <wrl.h>
#include <wrl/module.h>

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <mutex>
#include <thread>
#include <vector>

#include <sddl.h>
#include "guids.h"
#include "pattern.h"
#include "shared.h"

using namespace Microsoft::WRL;

#define RETURN_IF_FAILED(expr) do { HRESULT _hr = (expr); if (FAILED(_hr)) return _hr; } while (0)

namespace {

constexpr UINT32 kFps = 30;
constexpr LONGLONG kFrameDuration = 10'000'000LL / kFps; // en 100 ns

HRESULT CreateVideoType(UINT32 width, UINT32 height, IMFMediaType** out) {
    ComPtr<IMFMediaType> t;
    RETURN_IF_FAILED(MFCreateMediaType(&t));
    RETURN_IF_FAILED(t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video));
    RETURN_IF_FAILED(t->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12));
    RETURN_IF_FAILED(MFSetAttributeSize(t.Get(), MF_MT_FRAME_SIZE, width, height));
    RETURN_IF_FAILED(MFSetAttributeRatio(t.Get(), MF_MT_FRAME_RATE, kFps, 1));
    RETURN_IF_FAILED(MFSetAttributeRatio(t.Get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1));
    RETURN_IF_FAILED(t->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive));
    RETURN_IF_FAILED(t->SetUINT32(MF_MT_ALL_SAMPLES_INDEPENDENT, TRUE));
    RETURN_IF_FAILED(t->SetUINT32(MF_MT_FIXED_SIZE_SAMPLES, TRUE));
    RETURN_IF_FAILED(t->SetUINT32(MF_MT_DEFAULT_STRIDE, width));
    RETURN_IF_FAILED(t->SetUINT32(MF_MT_SAMPLE_SIZE, width * height * 3 / 2));
    RETURN_IF_FAILED(t->SetUINT32(MF_MT_AVG_BITRATE, width * height * 12 * kFps));
    *out = t.Detach();
    return S_OK;
}

HRESULT SetDeviceStreamAttributes(IMFAttributes* a) {
    RETURN_IF_FAILED(a->SetGUID(MF_DEVICESTREAM_STREAM_CATEGORY, PINNAME_VIDEO_CAPTURE));
    RETURN_IF_FAILED(a->SetUINT32(MF_DEVICESTREAM_STREAM_ID, 0));
    RETURN_IF_FAILED(a->SetUINT32(MF_DEVICESTREAM_FRAMESERVER_SHARED, 1));
    RETURN_IF_FAILED(a->SetUINT32(MF_DEVICESTREAM_ATTRIBUTE_FRAMESOURCE_TYPES, MFFrameSourceTypes_Color));
    return S_OK;
}

} // namespace

// ============================================================================
// Images envoyées par l'app Connector (mémoire partagée, voir shared.h)
// ============================================================================
class SharedFrames {
public:
    ~SharedFrames() { Close(); }

    /** Copie la dernière image de l'app (redimensionnée à w×h). false = pas d'image récente. */
    bool Read(BYTE* dst, UINT32 w, UINT32 h) {
        if (!m_view && !Open()) return false;
        auto* hd = reinterpret_cast<vcamshm::Header*>(m_view);
        hd->readerTickMs = GetTickCount64();
        if (hd->magic != vcamshm::kMagic || hd->width == 0 || hd->height == 0) return false;
        if (GetTickCount64() - hd->writeTickMs > vcamshm::kStaleMs) return false;
        const int64_t s1 = hd->seq;
        if (s1 & 1) return m_hasLast ? CopyLast(dst, w, h) : false;
        const UINT32 sw = hd->width, sh = hd->height;
        const BYTE* src = m_view + vcamshm::kHeaderSize;
        m_last.resize(static_cast<size_t>(sw) * sh * 3 / 2);
        memcpy(m_last.data(), src, m_last.size());
        if (hd->seq != s1) return m_hasLast ? CopyLast(dst, w, h) : false;
        m_lastW = sw; m_lastH = sh; m_hasLast = true;
        return CopyLast(dst, w, h);
    }

private:
    bool Open() {
        // Le service Frame Server peut créer un objet « Global\ » ; on autorise système, admins,
        // utilisateurs authentifiés et LOCAL SERVICE à lire / écrire.
        PSECURITY_DESCRIPTOR sd = nullptr;
        ConvertStringSecurityDescriptorToSecurityDescriptorW(L"D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GA;;;AU)(A;;GA;;;LS)", SDDL_REVISION_1, &sd, nullptr);
        SECURITY_ATTRIBUTES sa{ sizeof(sa), sd, FALSE };
        m_map = CreateFileMappingW(INVALID_HANDLE_VALUE, sd ? &sa : nullptr, PAGE_READWRITE, 0, vcamshm::kTotalSize, vcamshm::kName);
        if (sd) LocalFree(sd);
        if (!m_map) m_map = OpenFileMappingW(FILE_MAP_ALL_ACCESS, FALSE, vcamshm::kName);
        if (!m_map) return false;
        m_view = static_cast<BYTE*>(MapViewOfFile(m_map, FILE_MAP_ALL_ACCESS, 0, 0, vcamshm::kTotalSize));
        if (!m_view) { CloseHandle(m_map); m_map = nullptr; return false; }
        return true;
    }
    void Close() {
        if (m_view) UnmapViewOfFile(m_view);
        if (m_map) CloseHandle(m_map);
        m_view = nullptr; m_map = nullptr;
    }
    // Redimensionnement « plus proche voisin » NV12 → NV12 (l'app envoie déjà la bonne taille en général)
    bool CopyLast(BYTE* dst, UINT32 w, UINT32 h) {
        const UINT32 sw = m_lastW, sh = m_lastH;
        const BYTE* sy = m_last.data();
        const BYTE* suv = sy + static_cast<size_t>(sw) * sh;
        BYTE* dy = dst;
        BYTE* duv = dst + static_cast<size_t>(w) * h;
        if (sw == w && sh == h) { memcpy(dst, m_last.data(), static_cast<size_t>(w) * h * 3 / 2); return true; }
        for (UINT32 y = 0; y < h; ++y) {
            const BYTE* srow = sy + static_cast<size_t>(y * sh / h) * sw;
            BYTE* drow = dy + static_cast<size_t>(y) * w;
            for (UINT32 x = 0; x < w; ++x) drow[x] = srow[x * sw / w];
        }
        for (UINT32 y = 0; y < h / 2; ++y) {
            const BYTE* srow = suv + static_cast<size_t>(y * (sh / 2) / (h / 2)) * sw;
            BYTE* drow = duv + static_cast<size_t>(y) * w;
            for (UINT32 x = 0; x < w / 2; ++x) {
                const UINT32 sx = (x * (sw / 2) / (w / 2)) * 2;
                drow[x * 2] = srow[sx];
                drow[x * 2 + 1] = srow[sx + 1];
            }
        }
        return true;
    }

    HANDLE m_map = nullptr;
    BYTE* m_view = nullptr;
    std::vector<BYTE> m_last;
    UINT32 m_lastW = 0, m_lastH = 0;
    bool m_hasLast = false;
};

/** Image d'attente sobre : fond sombre + pastille bleue (iPhone absent ou webcam coupée). */
static void FillWaiting(BYTE* dst, UINT32 w, UINT32 h, uint64_t frame) {
    BYTE* uv = dst + static_cast<size_t>(w) * h;
    const int cx = w / 2, cy = h / 2;
    const int r = static_cast<int>(h / 14) + static_cast<int>((frame / 3) % 30 < 15 ? (frame / 3) % 15 : 30 - (frame / 3) % 30) / 3;
    for (UINT32 y = 0; y < h; ++y)
        for (UINT32 x = 0; x < w; ++x) {
            const int dx = static_cast<int>(x) - cx, dy = static_cast<int>(y) - cy;
            dst[static_cast<size_t>(y) * w + x] = (dx * dx + dy * dy <= r * r) ? 63 : 24; // bleu #0052FF ≈ Y 63
        }
    for (UINT32 y = 0; y < h / 2; ++y)
        for (UINT32 x = 0; x < w / 2; ++x) {
            const int dx = static_cast<int>(x * 2) - cx, dy = static_cast<int>(y * 2) - cy;
            const bool in = dx * dx + dy * dy <= r * r;
            uv[static_cast<size_t>(y) * w + x * 2] = in ? 240 : 128;
            uv[static_cast<size_t>(y) * w + x * 2 + 1] = in ? 110 : 128;
        }
}

// ============================================================================
// MediaStream
// ============================================================================
class MediaStream
    : public RuntimeClass<RuntimeClassFlags<ClassicCom>,
                          ChainInterfaces<IMFMediaStream2, IMFMediaStream, IMFMediaEventGenerator>,
                          IKsControl> {
public:
    HRESULT RuntimeClassInitialize(IMFMediaSource* source) {
        m_source = source; // référence faible logique : la source possède le flux
        RETURN_IF_FAILED(MFCreateEventQueue(&m_queue));
        RETURN_IF_FAILED(MFCreateAttributes(&m_attributes, 8));
        RETURN_IF_FAILED(SetDeviceStreamAttributes(m_attributes.Get()));

        ComPtr<IMFMediaType> t1080, t720;
        RETURN_IF_FAILED(CreateVideoType(1920, 1080, &t1080));
        RETURN_IF_FAILED(CreateVideoType(1280, 720, &t720));
        IMFMediaType* types[] = { t1080.Get(), t720.Get() };
        RETURN_IF_FAILED(MFCreateStreamDescriptor(0, ARRAYSIZE(types), types, &m_descriptor));
        ComPtr<IMFMediaTypeHandler> handler;
        RETURN_IF_FAILED(m_descriptor->GetMediaTypeHandler(&handler));
        RETURN_IF_FAILED(handler->SetCurrentMediaType(t1080.Get()));
        RETURN_IF_FAILED(SetDeviceStreamAttributes(m_descriptor.Get()));
        return S_OK;
    }

    ~MediaStream() override { StopWorker(); }

    IMFStreamDescriptor* Descriptor() { return m_descriptor.Get(); }
    IMFAttributes* Attributes() { return m_attributes.Get(); }

    HRESULT Start() {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_shutdown) return MF_E_SHUTDOWN;
        ComPtr<IMFMediaTypeHandler> handler;
        RETURN_IF_FAILED(m_descriptor->GetMediaTypeHandler(&handler));
        ComPtr<IMFMediaType> type;
        RETURN_IF_FAILED(handler->GetCurrentMediaType(&type));
        RETURN_IF_FAILED(MFGetAttributeSize(type.Get(), MF_MT_FRAME_SIZE, &m_width, &m_height));
        m_state = MF_STREAM_STATE_RUNNING;
        StartWorkerLocked();
        return m_queue->QueueEventParamVar(MEStreamStarted, GUID_NULL, S_OK, nullptr);
    }

    HRESULT Stop() {
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            if (m_shutdown) return MF_E_SHUTDOWN;
            m_state = MF_STREAM_STATE_STOPPED;
            m_requests.clear();
        }
        return m_queue->QueueEventParamVar(MEStreamStopped, GUID_NULL, S_OK, nullptr);
    }

    void Shutdown() {
        StopWorker();
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_shutdown) return;
        m_shutdown = true;
        m_requests.clear();
        if (m_queue) m_queue->Shutdown();
        m_source = nullptr;
    }

    // ----- IMFMediaEventGenerator -----
    STDMETHODIMP GetEvent(DWORD flags, IMFMediaEvent** ev) override {
        ComPtr<IMFMediaEventQueue> q;
        { std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN; q = m_queue; }
        return q->GetEvent(flags, ev);
    }
    STDMETHODIMP BeginGetEvent(IMFAsyncCallback* cb, IUnknown* state) override {
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_queue->BeginGetEvent(cb, state);
    }
    STDMETHODIMP EndGetEvent(IMFAsyncResult* r, IMFMediaEvent** ev) override {
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_queue->EndGetEvent(r, ev);
    }
    STDMETHODIMP QueueEvent(MediaEventType t, REFGUID g, HRESULT hr, const PROPVARIANT* v) override {
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_queue->QueueEventParamVar(t, g, hr, v);
    }

    // ----- IMFMediaStream -----
    STDMETHODIMP GetMediaSource(IMFMediaSource** src) override {
        if (!src) return E_POINTER;
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown || !m_source) return MF_E_SHUTDOWN;
        *src = m_source; (*src)->AddRef();
        return S_OK;
    }
    STDMETHODIMP GetStreamDescriptor(IMFStreamDescriptor** sd) override {
        if (!sd) return E_POINTER;
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_descriptor.CopyTo(sd);
    }
    STDMETHODIMP RequestSample(IUnknown* token) override {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_shutdown) return MF_E_SHUTDOWN;
        if (m_state != MF_STREAM_STATE_RUNNING) return MF_E_INVALIDREQUEST;
        m_requests.emplace_back(token);
        m_cv.notify_one();
        return S_OK;
    }

    // ----- IMFMediaStream2 -----
    STDMETHODIMP SetStreamState(MF_STREAM_STATE state) override {
        if (state == MF_STREAM_STATE_RUNNING) return Start();
        if (state == MF_STREAM_STATE_STOPPED) return Stop();
        std::lock_guard<std::mutex> lock(m_mutex);
        m_state = state;
        return S_OK;
    }
    STDMETHODIMP GetStreamState(MF_STREAM_STATE* state) override {
        if (!state) return E_POINTER;
        std::lock_guard<std::mutex> lock(m_mutex);
        *state = m_state;
        return S_OK;
    }

    // ----- IKsControl : aucune propriété exposée -----
    STDMETHODIMP KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG*) override { return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND); }
    STDMETHODIMP KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG*) override { return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND); }
    STDMETHODIMP KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG*) override { return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND); }

private:
    void StartWorkerLocked() {
        if (m_worker.joinable()) return;
        m_stopWorker = false;
        m_worker = std::thread([this] { WorkerLoop(); });
    }
    void StopWorker() {
        { std::lock_guard<std::mutex> lock(m_mutex); m_stopWorker = true; }
        m_cv.notify_all();
        if (m_worker.joinable() && m_worker.get_id() != std::this_thread::get_id()) m_worker.join();
    }

    // Livre une image par requête, cadencée à 30 i/s.
    void WorkerLoop() {
        using clock = std::chrono::steady_clock;
        auto next = clock::now();
        const auto period = std::chrono::microseconds(1'000'000 / kFps);
        for (;;) {
            ComPtr<IUnknown> token;
            UINT32 w, h;
            {
                std::unique_lock<std::mutex> lock(m_mutex);
                m_cv.wait(lock, [this] { return m_stopWorker || !m_requests.empty(); });
                if (m_stopWorker) return;
                token = m_requests.front();
                m_requests.pop_front();
                w = m_width; h = m_height;
            }
            const auto now = clock::now();
            if (next < now - period) next = now; // on a pris du retard : on ne rattrape pas en rafale
            std::this_thread::sleep_until(next);
            next += period;

            ComPtr<IMFSample> sample;
            if (FAILED(BuildSample(w, h, token.Get(), &sample))) continue;
            std::lock_guard<std::mutex> lock(m_mutex);
            if (m_shutdown || m_state != MF_STREAM_STATE_RUNNING) continue;
            m_queue->QueueEventParamUnk(MEMediaSample, GUID_NULL, S_OK, sample.Get());
        }
    }

    HRESULT BuildSample(UINT32 w, UINT32 h, IUnknown* token, IMFSample** out) {
        const DWORD size = w * h * 3 / 2;
        ComPtr<IMFMediaBuffer> buffer;
        RETURN_IF_FAILED(MFCreateMemoryBuffer(size, &buffer));
        BYTE* data = nullptr;
        RETURN_IF_FAILED(buffer->Lock(&data, nullptr, nullptr));
        // image de l'iPhone envoyée par Connector, sinon image d'attente
        if (!m_frames.Read(data, w, h)) FillWaiting(data, w, h, m_frameIndex);
        m_frameIndex++;
        buffer->Unlock();
        RETURN_IF_FAILED(buffer->SetCurrentLength(size));

        ComPtr<IMFSample> sample;
        RETURN_IF_FAILED(MFCreateSample(&sample));
        RETURN_IF_FAILED(sample->AddBuffer(buffer.Get()));
        RETURN_IF_FAILED(sample->SetSampleTime(MFGetSystemTime()));
        RETURN_IF_FAILED(sample->SetSampleDuration(kFrameDuration));
        RETURN_IF_FAILED(sample->SetUINT32(MFSampleExtension_CleanPoint, TRUE));
        if (token) RETURN_IF_FAILED(sample->SetUnknown(MFSampleExtension_Token, token));
        *out = sample.Detach();
        return S_OK;
    }

    std::mutex m_mutex;
    std::condition_variable m_cv;
    std::thread m_worker;
    bool m_stopWorker = false;
    bool m_shutdown = false;
    MF_STREAM_STATE m_state = MF_STREAM_STATE_STOPPED;
    std::deque<ComPtr<IUnknown>> m_requests;
    UINT32 m_width = 1920, m_height = 1080;
    uint64_t m_frameIndex = 0;
    SharedFrames m_frames;

    IMFMediaSource* m_source = nullptr;
    ComPtr<IMFMediaEventQueue> m_queue;
    ComPtr<IMFAttributes> m_attributes;
    ComPtr<IMFStreamDescriptor> m_descriptor;
};

// ============================================================================
// MediaSource
// ============================================================================
class MediaSource
    : public RuntimeClass<RuntimeClassFlags<ClassicCom>,
                          ChainInterfaces<IMFMediaSourceEx, IMFMediaSource, IMFMediaEventGenerator>,
                          IMFGetService, IKsControl> {
public:
    HRESULT RuntimeClassInitialize() {
        RETURN_IF_FAILED(MFCreateEventQueue(&m_queue));
        RETURN_IF_FAILED(MFCreateAttributes(&m_attributes, 4));
        RETURN_IF_FAILED(MakeAndInitialize<MediaStream>(&m_stream, static_cast<IMFMediaSource*>(this)));
        IMFStreamDescriptor* sd[] = { m_stream->Descriptor() };
        RETURN_IF_FAILED(MFCreatePresentationDescriptor(1, sd, &m_presentation));
        RETURN_IF_FAILED(m_presentation->SelectStream(0));
        return S_OK;
    }

    // ----- IMFMediaEventGenerator -----
    STDMETHODIMP GetEvent(DWORD flags, IMFMediaEvent** ev) override {
        ComPtr<IMFMediaEventQueue> q;
        { std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN; q = m_queue; }
        return q->GetEvent(flags, ev);
    }
    STDMETHODIMP BeginGetEvent(IMFAsyncCallback* cb, IUnknown* state) override {
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_queue->BeginGetEvent(cb, state);
    }
    STDMETHODIMP EndGetEvent(IMFAsyncResult* r, IMFMediaEvent** ev) override {
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_queue->EndGetEvent(r, ev);
    }
    STDMETHODIMP QueueEvent(MediaEventType t, REFGUID g, HRESULT hr, const PROPVARIANT* v) override {
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_queue->QueueEventParamVar(t, g, hr, v);
    }

    // ----- IMFMediaSource -----
    STDMETHODIMP GetCharacteristics(DWORD* c) override {
        if (!c) return E_POINTER;
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        *c = MFMEDIASOURCE_IS_LIVE;
        return S_OK;
    }
    STDMETHODIMP CreatePresentationDescriptor(IMFPresentationDescriptor** pd) override {
        if (!pd) return E_POINTER;
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_presentation->Clone(pd);
    }
    STDMETHODIMP Start(IMFPresentationDescriptor* pd, const GUID* timeFormat, const PROPVARIANT* startPos) override {
        if (!pd || !startPos) return E_INVALIDARG;
        if (timeFormat && *timeFormat != GUID_NULL) return MF_E_UNSUPPORTED_TIME_FORMAT;
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_shutdown) return MF_E_SHUTDOWN;

        DWORD count = 0;
        RETURN_IF_FAILED(pd->GetStreamDescriptorCount(&count));
        for (DWORD i = 0; i < count; ++i) {
            BOOL selected = FALSE;
            ComPtr<IMFStreamDescriptor> sd;
            RETURN_IF_FAILED(pd->GetStreamDescriptorByIndex(i, &selected, &sd));
            DWORD id = 0;
            RETURN_IF_FAILED(sd->GetStreamIdentifier(&id));
            if (id != 0) return MF_E_INVALIDSTREAMNUMBER;
            if (selected) {
                RETURN_IF_FAILED(m_presentation->SelectStream(0));
                ComPtr<IUnknown> unk;
                RETURN_IF_FAILED(m_stream.As(&unk));
                RETURN_IF_FAILED(m_queue->QueueEventParamUnk(m_streamAnnounced ? MEUpdatedStream : MENewStream, GUID_NULL, S_OK, unk.Get()));
                m_streamAnnounced = true;
                RETURN_IF_FAILED(m_stream->Start());
            } else {
                m_presentation->DeselectStream(0);
            }
        }
        PROPVARIANT time; PropVariantInit(&time);
        time.vt = VT_I8; time.hVal.QuadPart = MFGetSystemTime();
        return m_queue->QueueEventParamVar(MESourceStarted, GUID_NULL, S_OK, &time);
    }
    STDMETHODIMP Stop() override {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_shutdown) return MF_E_SHUTDOWN;
        m_stream->Stop();
        return m_queue->QueueEventParamVar(MESourceStopped, GUID_NULL, S_OK, nullptr);
    }
    STDMETHODIMP Pause() override { return MF_E_INVALID_STATE_TRANSITION; }
    STDMETHODIMP Shutdown() override {
        ComPtr<MediaStream> stream;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            if (m_shutdown) return MF_E_SHUTDOWN;
            m_shutdown = true;
            m_queue->Shutdown();
            stream = m_stream;
        }
        if (stream) stream->Shutdown();
        return S_OK;
    }

    // ----- IMFMediaSourceEx -----
    STDMETHODIMP GetSourceAttributes(IMFAttributes** a) override {
        if (!a) return E_POINTER;
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        return m_attributes.CopyTo(a);
    }
    STDMETHODIMP GetStreamAttributes(DWORD id, IMFAttributes** a) override {
        if (!a) return E_POINTER;
        if (id != 0) return MF_E_INVALIDSTREAMNUMBER;
        std::lock_guard<std::mutex> lock(m_mutex); if (m_shutdown) return MF_E_SHUTDOWN;
        *a = m_stream->Attributes(); (*a)->AddRef();
        return S_OK;
    }
    STDMETHODIMP SetD3DManager(IUnknown*) override { return S_OK; }

    // ----- IMFGetService -----
    STDMETHODIMP GetService(REFGUID, REFIID, LPVOID*) override { return MF_E_UNSUPPORTED_SERVICE; }

    // ----- IKsControl -----
    STDMETHODIMP KsProperty(PKSPROPERTY, ULONG, LPVOID, ULONG, ULONG*) override { return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND); }
    STDMETHODIMP KsMethod(PKSMETHOD, ULONG, LPVOID, ULONG, ULONG*) override { return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND); }
    STDMETHODIMP KsEvent(PKSEVENT, ULONG, LPVOID, ULONG, ULONG*) override { return HRESULT_FROM_WIN32(ERROR_SET_NOT_FOUND); }

private:
    std::mutex m_mutex;
    bool m_shutdown = false;
    bool m_streamAnnounced = false;
    ComPtr<IMFMediaEventQueue> m_queue;
    ComPtr<IMFAttributes> m_attributes;
    ComPtr<IMFPresentationDescriptor> m_presentation;
    ComPtr<MediaStream> m_stream;
};

// ============================================================================
// Activator — l'objet COM enregistré (IMFActivate)
// ============================================================================
class __declspec(uuid("9C3A1F64-2B7E-4D85-A0C9-5E1F7B2D8A36")) Activator
    : public RuntimeClass<RuntimeClassFlags<ClassicCom>, ChainInterfaces<IMFActivate, IMFAttributes>> {
public:
    HRESULT RuntimeClassInitialize() { return MFCreateAttributes(&m_attr, 4); }

    // ----- IMFActivate -----
    STDMETHODIMP ActivateObject(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        std::lock_guard<std::mutex> lock(m_mutex);
        if (!m_source) RETURN_IF_FAILED(MakeAndInitialize<MediaSource>(&m_source));
        return m_source.CopyTo(riid, ppv);
    }
    STDMETHODIMP ShutdownObject() override {
        std::lock_guard<std::mutex> lock(m_mutex);
        if (m_source) { m_source->Shutdown(); m_source.Reset(); }
        return S_OK;
    }
    STDMETHODIMP DetachObject() override {
        std::lock_guard<std::mutex> lock(m_mutex);
        m_source.Reset();
        return S_OK;
    }

    // ----- IMFAttributes : délégation -----
    STDMETHODIMP GetItem(REFGUID k, PROPVARIANT* v) override { return m_attr->GetItem(k, v); }
    STDMETHODIMP GetItemType(REFGUID k, MF_ATTRIBUTE_TYPE* t) override { return m_attr->GetItemType(k, t); }
    STDMETHODIMP CompareItem(REFGUID k, REFPROPVARIANT v, BOOL* r) override { return m_attr->CompareItem(k, v, r); }
    STDMETHODIMP Compare(IMFAttributes* t, MF_ATTRIBUTES_MATCH_TYPE m, BOOL* r) override { return m_attr->Compare(t, m, r); }
    STDMETHODIMP GetUINT32(REFGUID k, UINT32* v) override { return m_attr->GetUINT32(k, v); }
    STDMETHODIMP GetUINT64(REFGUID k, UINT64* v) override { return m_attr->GetUINT64(k, v); }
    STDMETHODIMP GetDouble(REFGUID k, double* v) override { return m_attr->GetDouble(k, v); }
    STDMETHODIMP GetGUID(REFGUID k, GUID* v) override { return m_attr->GetGUID(k, v); }
    STDMETHODIMP GetStringLength(REFGUID k, UINT32* l) override { return m_attr->GetStringLength(k, l); }
    STDMETHODIMP GetString(REFGUID k, LPWSTR s, UINT32 n, UINT32* l) override { return m_attr->GetString(k, s, n, l); }
    STDMETHODIMP GetAllocatedString(REFGUID k, LPWSTR* s, UINT32* l) override { return m_attr->GetAllocatedString(k, s, l); }
    STDMETHODIMP GetBlobSize(REFGUID k, UINT32* n) override { return m_attr->GetBlobSize(k, n); }
    STDMETHODIMP GetBlob(REFGUID k, UINT8* b, UINT32 n, UINT32* s) override { return m_attr->GetBlob(k, b, n, s); }
    STDMETHODIMP GetAllocatedBlob(REFGUID k, UINT8** b, UINT32* s) override { return m_attr->GetAllocatedBlob(k, b, s); }
    STDMETHODIMP GetUnknown(REFGUID k, REFIID r, LPVOID* p) override { return m_attr->GetUnknown(k, r, p); }
    STDMETHODIMP SetItem(REFGUID k, REFPROPVARIANT v) override { return m_attr->SetItem(k, v); }
    STDMETHODIMP DeleteItem(REFGUID k) override { return m_attr->DeleteItem(k); }
    STDMETHODIMP DeleteAllItems() override { return m_attr->DeleteAllItems(); }
    STDMETHODIMP SetUINT32(REFGUID k, UINT32 v) override { return m_attr->SetUINT32(k, v); }
    STDMETHODIMP SetUINT64(REFGUID k, UINT64 v) override { return m_attr->SetUINT64(k, v); }
    STDMETHODIMP SetDouble(REFGUID k, double v) override { return m_attr->SetDouble(k, v); }
    STDMETHODIMP SetGUID(REFGUID k, REFGUID v) override { return m_attr->SetGUID(k, v); }
    STDMETHODIMP SetString(REFGUID k, LPCWSTR v) override { return m_attr->SetString(k, v); }
    STDMETHODIMP SetBlob(REFGUID k, const UINT8* b, UINT32 n) override { return m_attr->SetBlob(k, b, n); }
    STDMETHODIMP SetUnknown(REFGUID k, IUnknown* u) override { return m_attr->SetUnknown(k, u); }
    STDMETHODIMP LockStore() override { return m_attr->LockStore(); }
    STDMETHODIMP UnlockStore() override { return m_attr->UnlockStore(); }
    STDMETHODIMP GetCount(UINT32* n) override { return m_attr->GetCount(n); }
    STDMETHODIMP GetItemByIndex(UINT32 i, GUID* k, PROPVARIANT* v) override { return m_attr->GetItemByIndex(i, k, v); }
    STDMETHODIMP CopyAllItems(IMFAttributes* d) override { return m_attr->CopyAllItems(d); }

private:
    std::mutex m_mutex;
    ComPtr<IMFAttributes> m_attr;
    ComPtr<MediaSource> m_source;
};

CoCreatableClass(Activator);

// ============================================================================
// Points d'entrée de la DLL
// ============================================================================
static HMODULE g_module = nullptr;

BOOL APIENTRY DllMain(HMODULE module, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) {
        g_module = module;
        DisableThreadLibraryCalls(module);
    }
    return TRUE;
}

STDAPI DllGetClassObject(REFCLSID clsid, REFIID riid, void** ppv) {
    return Module<InProc>::GetModule().GetClassObject(clsid, riid, ppv);
}

STDAPI DllCanUnloadNow() {
    return Module<InProc>::GetModule().GetObjectCount() == 0 ? S_OK : S_FALSE;
}

// Enregistrement dans HKLM (le service Frame Server ne lit pas HKCU) : nécessite les droits admin.
STDAPI DllRegisterServer() {
    wchar_t path[MAX_PATH];
    if (!GetModuleFileNameW(g_module, path, MAX_PATH)) return HRESULT_FROM_WIN32(GetLastError());
    const std::wstring key = std::wstring(L"Software\\Classes\\CLSID\\") + CONNECTOR_VCAM_CLSID_STRING;
    HKEY h = nullptr;
    LSTATUS s = RegCreateKeyExW(HKEY_LOCAL_MACHINE, key.c_str(), 0, nullptr, 0, KEY_WRITE, nullptr, &h, nullptr);
    if (s != ERROR_SUCCESS) return HRESULT_FROM_WIN32(s);
    RegSetValueExW(h, nullptr, 0, REG_SZ, reinterpret_cast<const BYTE*>(CONNECTOR_VCAM_FRIENDLY_NAME), sizeof(CONNECTOR_VCAM_FRIENDLY_NAME));
    RegCloseKey(h);
    s = RegCreateKeyExW(HKEY_LOCAL_MACHINE, (key + L"\\InprocServer32").c_str(), 0, nullptr, 0, KEY_WRITE, nullptr, &h, nullptr);
    if (s != ERROR_SUCCESS) return HRESULT_FROM_WIN32(s);
    RegSetValueExW(h, nullptr, 0, REG_SZ, reinterpret_cast<const BYTE*>(path), static_cast<DWORD>((wcslen(path) + 1) * sizeof(wchar_t)));
    const wchar_t model[] = L"Both";
    RegSetValueExW(h, L"ThreadingModel", 0, REG_SZ, reinterpret_cast<const BYTE*>(model), sizeof(model));
    RegCloseKey(h);
    return S_OK;
}

STDAPI DllUnregisterServer() {
    const std::wstring key = std::wstring(L"Software\\Classes\\CLSID\\") + CONNECTOR_VCAM_CLSID_STRING;
    LSTATUS s = RegDeleteTreeW(HKEY_LOCAL_MACHINE, key.c_str());
    return (s == ERROR_SUCCESS || s == ERROR_FILE_NOT_FOUND) ? S_OK : HRESULT_FROM_WIN32(s);
}
