#include <switch.h>

int main(void) {
    PadState pad;
    Framebuffer fb;
    padConfigureInput(8, HidNpadStyleSet_NpadStandard);
    padInitializeAny(&pad);
    if (R_FAILED(framebufferCreate(&fb, nwindowGetDefault(), 640, 360, PIXEL_FORMAT_RGBA_8888, 2))) return 1;
    if (R_FAILED(framebufferMakeLinear(&fb))) return 2;

    for (u32 frame = 0; appletMainLoop(); ++frame) {
        padUpdate(&pad);
        u64 keys = padGetButtons(&pad);
        HidAnalogStickState stick = padGetStickPos(&pad, 0);
        u32 color = keys & HidNpadButton_A ? 0xff00ff00 : 0xff0000ff;
        u32 stride;
        u32 *pixels = framebufferBegin(&fb, &stride);
        for (u32 y = 0; y < 360; y++) {
            u32 band = y < 90 ? RGBA8_MAXALPHA(frame * 5, 100, 220)
                     : y < 270 ? color
                     : stick.x > 5000 ? 0xffff00ff : 0xffff0000;
            for (u32 x = 0; x < 640; x++) pixels[y * (stride / 4) + x] = band;
        }
        framebufferEnd(&fb);
    }
    framebufferClose(&fb);
    return 0;
}
