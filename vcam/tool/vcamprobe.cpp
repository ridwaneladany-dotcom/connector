// vcamprobe — vérifie que « Connector Camera » est visible et qu'elle produit des images.
//  1. liste les caméras vues par Media Foundation (Teams, Meet/Chromium, appli Caméra…)
//  2. liste les caméras vues par DirectShow (Zoom, Discord, OBS… selon les versions)
//  3. lit 90 images de Connector Camera via IMFSourceReader : résolution, i/s mesurés
//  4. enregistre la dernière image en BMP (vcamprobe.bmp) pour contrôle visuel
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <dshow.h>
#include <wrl/client.h>
#include <chrono>
#include <cstdio>
#include <string>
#include <vector>

using Microsoft::WRL::ComPtr;

static void ListDirectShow() {
    wprintf(L"\n[DirectShow]\n");
    ComPtr<ICreateDevEnum> devEnum;
    if (FAILED(CoCreateInstance(CLSID_SystemDeviceEnum, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&devEnum)))) return;
    ComPtr<IEnumMoniker> e;
    if (devEnum->CreateClassEnumerator(CLSID_VideoInputDeviceCategory, &e, 0) != S_OK) { wprintf(L"  (aucune)\n"); return; }
    ComPtr<IMoniker> m;
    while (e->Next(1, &m, nullptr) == S_OK) {
        ComPtr<IPropertyBag> bag;
        if (SUCCEEDED(m->BindToStorage(nullptr, nullptr, IID_PPV_ARGS(&bag)))) {
            VARIANT v; VariantInit(&v);
            if (SUCCEEDED(bag->Read(L"FriendlyName", &v, nullptr))) wprintf(L"  - %s\n", v.bstrVal);
            VariantClear(&v);
        }
        m.Reset();
    }
}

static void SaveBmpFromNV12(const BYTE* src, UINT32 w, UINT32 h, LONG stride, const wchar_t* path) {
    std::vector<BYTE> rgb(static_cast<size_t>(w) * h * 3);
    const BYTE* uv = src + static_cast<size_t>(stride) * h;
    for (UINT32 y = 0; y < h; ++y)
        for (UINT32 x = 0; x < w; ++x) {
            int Y = src[y * stride + x] - 16, U = uv[(y / 2) * stride + (x & ~1u)] - 128, V = uv[(y / 2) * stride + (x & ~1u) + 1] - 128;
            auto clip = [](int c) { return static_cast<BYTE>(c < 0 ? 0 : c > 255 ? 255 : c); };
            BYTE* p = &rgb[((h - 1 - y) * w + x) * 3]; // BMP : de bas en haut, BGR
            p[2] = clip((298 * Y + 459 * V + 128) >> 8);
            p[1] = clip((298 * Y - 55 * U - 136 * V + 128) >> 8);
            p[0] = clip((298 * Y + 541 * U + 128) >> 8);
        }
    BITMAPFILEHEADER fh{}; BITMAPINFOHEADER ih{};
    ih.biSize = sizeof(ih); ih.biWidth = w; ih.biHeight = h; ih.biPlanes = 1; ih.biBitCount = 24; ih.biSizeImage = static_cast<DWORD>(rgb.size());
    fh.bfType = 0x4D42; fh.bfOffBits = sizeof(fh) + sizeof(ih); fh.bfSize = fh.bfOffBits + ih.biSizeImage;
    FILE* f = nullptr;
    if (_wfopen_s(&f, path, L"wb") == 0 && f) { fwrite(&fh, sizeof(fh), 1, f); fwrite(&ih, sizeof(ih), 1, f); fwrite(rgb.data(), 1, rgb.size(), f); fclose(f); }
}

int wmain() {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    MFStartup(MF_VERSION);

    wprintf(L"[Media Foundation]\n");
    ComPtr<IMFAttributes> attr;
    MFCreateAttributes(&attr, 1);
    attr->SetGUID(MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE, MF_DEVSOURCE_ATTRIBUTE_SOURCE_TYPE_VIDCAP_GUID);
    IMFActivate** devices = nullptr; UINT32 count = 0;
    HRESULT hr = MFEnumDeviceSources(attr.Get(), &devices, &count);
    if (FAILED(hr)) { wprintf(L"MFEnumDeviceSources : 0x%08X\n", hr); return 1; }
    IMFActivate* target = nullptr;
    for (UINT32 i = 0; i < count; ++i) {
        wchar_t* name = nullptr; UINT32 len = 0;
        devices[i]->GetAllocatedString(MF_DEVSOURCE_ATTRIBUTE_FRIENDLY_NAME, &name, &len);
        wprintf(L"  - %s\n", name ? name : L"?");
        if (name && wcsstr(name, L"Connector")) target = devices[i];
        CoTaskMemFree(name);
    }
    ListDirectShow();

    if (!target) { wprintf(L"\nRÉSULTAT : Connector Camera introuvable dans Media Foundation.\n"); return 2; }

    wprintf(L"\n[Lecture de Connector Camera]\n");
    ComPtr<IMFMediaSource> source;
    hr = target->ActivateObject(IID_PPV_ARGS(&source));
    if (FAILED(hr)) { wprintf(L"ActivateObject : 0x%08X\n", hr); return 3; }
    ComPtr<IMFSourceReader> reader;
    hr = MFCreateSourceReaderFromMediaSource(source.Get(), nullptr, &reader);
    if (FAILED(hr)) { wprintf(L"SourceReader : 0x%08X\n", hr); return 4; }

    for (DWORD i = 0;; ++i) {
        ComPtr<IMFMediaType> t;
        if (FAILED(reader->GetNativeMediaType(0, i, &t))) break;
        GUID sub{}; UINT32 w = 0, h = 0, n = 0, d = 0;
        t->GetGUID(MF_MT_SUBTYPE, &sub); MFGetAttributeSize(t.Get(), MF_MT_FRAME_SIZE, &w, &h); MFGetAttributeRatio(t.Get(), MF_MT_FRAME_RATE, &n, &d);
        wprintf(L"  format %u : %s %ux%u @ %u/%u\n", i, sub == MFVideoFormat_NV12 ? L"NV12" : L"autre", w, h, n, d);
    }

    ComPtr<IMFMediaType> cur;
    reader->GetCurrentMediaType(0, &cur);
    UINT32 w = 0, h = 0; MFGetAttributeSize(cur.Get(), MF_MT_FRAME_SIZE, &w, &h);

    const int N = 90;
    auto t0 = std::chrono::steady_clock::now();
    int got = 0;
    ComPtr<IMFSample> last;
    for (int i = 0; i < N; ++i) {
        DWORD flags = 0; LONGLONG ts = 0; ComPtr<IMFSample> s;
        hr = reader->ReadSample(MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, nullptr, &flags, &ts, &s);
        if (FAILED(hr)) { wprintf(L"ReadSample : 0x%08X\n", hr); break; }
        if (s) { ++got; last = s; }
        if (i == 0) t0 = std::chrono::steady_clock::now(); // on ignore le démarrage
    }
    double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    wprintf(L"  %d images reçues, %.1f i/s mesurés, %ux%u\n", got, (got - 1) / secs, w, h);

    if (last) {
        ComPtr<IMFMediaBuffer> buf; last->ConvertToContiguousBuffer(&buf);
        BYTE* data = nullptr; DWORD len = 0;
        if (SUCCEEDED(buf->Lock(&data, nullptr, &len))) {
            if (len >= w * h * 3 / 2) SaveBmpFromNV12(data, w, h, static_cast<LONG>(w), L"vcamprobe.bmp");
            buf->Unlock();
            wprintf(L"  dernière image enregistrée : vcamprobe.bmp\n");
        }
    }
    source->Shutdown();
    for (UINT32 i = 0; i < count; ++i) devices[i]->Release();
    CoTaskMemFree(devices);
    wprintf(L"\nRÉSULTAT : %s\n", got >= N - 2 ? L"OK" : L"ÉCHEC");
    MFShutdown();
    return got >= N - 2 ? 0 : 5;
}
