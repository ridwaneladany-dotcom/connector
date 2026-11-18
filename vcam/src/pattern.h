#pragma once
// Mire de test NV12 animée (Preuve A) : barres de couleur qui défilent + un carré blanc qui rebondit
// + un compteur binaire d'images en haut à gauche (permet de voir que l'image vit).
#include <cstdint>
#include <cstring>

namespace pattern {

struct Yuv { uint8_t y, u, v; };

// BT.709, plage limitée : blanc, jaune, cyan, vert, magenta, rouge, bleu (#0052FF), noir
static const Yuv kBars[8] = {
    {235, 128, 128}, {219, 16, 138}, {188, 154, 16}, {173, 42, 26},
    {78, 214, 230},  {63, 102, 240}, {67, 230, 111}, {16, 128, 128},
};

inline void FillNV12(uint8_t* dst, uint32_t width, uint32_t height, uint32_t stride, uint64_t frame) {
    uint8_t* yPlane = dst;
    uint8_t* uvPlane = dst + static_cast<size_t>(stride) * height;
    const uint32_t barW = width / 8;
    const uint32_t shift = static_cast<uint32_t>((frame * 6) % width);

    // carré qui rebondit
    const uint32_t box = height / 6;
    const uint32_t rangeX = width - box, rangeY = height - box;
    uint32_t bx = static_cast<uint32_t>((frame * 9) % (2 * rangeX)); if (bx > rangeX) bx = 2 * rangeX - bx;
    uint32_t by = static_cast<uint32_t>((frame * 5) % (2 * rangeY)); if (by > rangeY) by = 2 * rangeY - by;

    // compteur binaire 16 bits (cases de 24 px)
    const uint32_t cell = 24;

    for (uint32_t y = 0; y < height; ++y) {
        uint8_t* row = yPlane + static_cast<size_t>(y) * stride;
        for (uint32_t x = 0; x < width; ++x) {
            uint8_t v = kBars[((x + shift) % width) / barW % 8].y;
            if (x >= bx && x < bx + box && y >= by && y < by + box) v = 235;
            if (y < cell && x < cell * 16) v = ((frame >> (15 - x / cell)) & 1) ? 235 : 16;
            row[x] = v;
        }
    }
    for (uint32_t y = 0; y < height / 2; ++y) {
        uint8_t* row = uvPlane + static_cast<size_t>(y) * stride;
        for (uint32_t x = 0; x < width / 2; ++x) {
            const uint32_t px = x * 2, py = y * 2;
            Yuv c = kBars[((px + shift) % width) / barW % 8];
            if ((px >= bx && px < bx + box && py >= by && py < by + box) || (py < cell && px < cell * 16)) { c.u = 128; c.v = 128; }
            row[x * 2] = c.u;
            row[x * 2 + 1] = c.v;
        }
    }
}

} // namespace pattern
