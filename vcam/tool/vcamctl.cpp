// vcamctl — crée la caméra virtuelle « Connector Camera » pour la session en cours.
// Usage : vcamctl            -> crée la caméra, la garde active jusqu'à Entrée, puis la retire
//         vcamctl --seconds N -> idem mais s'arrête après N secondes (tests automatisés)
// La DLL ConnectorVCam.dll doit avoir été enregistrée au préalable (regsvr32, en admin).
#include <windows.h>
#include <mfapi.h>
#include <mfvirtualcamera.h>
#include <wrl/client.h>
#include <cstdio>
#include <cstdlib>
#include <cwchar>
#include <iostream>
#include <string>

#include "../src/guids.h"

using Microsoft::WRL::ComPtr;

int wmain(int argc, wchar_t** argv) {
    int seconds = -1;
    for (int i = 1; i < argc; ++i)
        if (!wcscmp(argv[i], L"--seconds") && i + 1 < argc) seconds = _wtoi(argv[++i]);

    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (SUCCEEDED(hr)) hr = MFStartup(MF_VERSION);
    if (FAILED(hr)) { wprintf(L"MFStartup a échoué : 0x%08X\n", hr); return 1; }

    ComPtr<IMFVirtualCamera> cam;
    hr = MFCreateVirtualCamera(MFVirtualCameraType_SoftwareCameraSource,
                               MFVirtualCameraLifetime_Session,
                               MFVirtualCameraAccess_CurrentUser,
                               CONNECTOR_VCAM_FRIENDLY_NAME,
                               CONNECTOR_VCAM_CLSID_STRING,
                               nullptr, 0, &cam);
    if (FAILED(hr)) { wprintf(L"MFCreateVirtualCamera a échoué : 0x%08X\n", hr); return 2; }

    hr = cam->Start(nullptr);
    if (FAILED(hr)) { wprintf(L"Start a échoué : 0x%08X\n", hr); return 3; }

    wprintf(L"Connector Camera est active.\n");
    fflush(stdout);
    if (seconds >= 0) Sleep(seconds * 1000);
    else { wprintf(L"Appuie sur Entrée pour la retirer...\n"); std::wstring s; std::getline(std::wcin, s); }

    cam->Remove();
    cam->Shutdown();
    cam.Reset();
    MFShutdown();
    CoUninitialize();
    wprintf(L"Caméra retirée.\n");
    return 0;
}
