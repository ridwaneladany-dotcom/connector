#pragma once
// Mémoire partagée entre l'app Connector (écrit les images) et la DLL caméra virtuelle (lit).
// La DLL tourne dans le service « Frame Server » (LOCAL SERVICE) : c'est elle qui crée l'objet
// dans l'espace « Global\ » (privilège SeCreateGlobalPrivilege) et autorise les utilisateurs à écrire.
// L'app ouvre l'objet s'il existe, c'est-à-dire seulement quand une app d'appel utilise la caméra.
//
// Verrou par numéro de séquence : l'écrivain passe `seq` à impair, écrit, puis à pair.
// Le lecteur copie l'image et vérifie que `seq` n'a pas changé et est pair.
#include <cstdint>

namespace vcamshm {

constexpr wchar_t kName[] = L"Global\\ConnectorVCamFrames";
constexpr uint32_t kMagic = 0x54434E43;   // "CNCT"
constexpr uint32_t kVersion = 1;
constexpr uint32_t kMaxWidth = 1920;
constexpr uint32_t kMaxHeight = 1080;
constexpr uint32_t kHeaderSize = 64;
constexpr uint32_t kFrameBytes = kMaxWidth * kMaxHeight * 3 / 2; // NV12
constexpr uint32_t kTotalSize = kHeaderSize + kFrameBytes;
constexpr uint64_t kStaleMs = 1500; // au-delà, image d'attente

#pragma pack(push, 1)
struct Header {
    uint32_t magic;
    uint32_t version;
    uint32_t width;          // largeur de l'image NV12 écrite (≤ kMaxWidth)
    uint32_t height;
    volatile int64_t seq;    // pair = stable, impair = écriture en cours
    uint64_t writeTickMs;    // GetTickCount64() au moment de l'écriture
    uint64_t readerTickMs;   // GetTickCount64() de la dernière lecture (l'app sait si la caméra est utilisée)
    uint8_t reserved[kHeaderSize - 40];
};
#pragma pack(pop)
static_assert(sizeof(Header) == kHeaderSize, "en-tête : 64 octets");

} // namespace vcamshm
