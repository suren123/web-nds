#include <NDS.h>
#include <GPU.h>
#include <SPU.h>
#include <NDSCart.h>
#include <Config.h>
#include <SPI.h>
#include <cstdio>
#include <cstring>
#include <cstdint>
#include "FreeBIOS_Data.h"
static uint32_t pixels[256*384];
static int16_t audio[4096*2];
extern "C" {
int boot(){strcpy(Config::BIOS9Path,"/bios9.bin");strcpy(Config::BIOS7Path,"/bios7.bin");strcpy(Config::FirmwarePath,"/firmware.bin");Config::DLDIEnable=0;int ok=NDS::Init();GPU::InitRenderer(0);GPU::RenderSettings settings{};settings.Soft_Threaded=false;GPU::SetRenderSettings(0,settings);return ok;}
unsigned char* romBuffer(){return NDSCart::CartROM;}
int load(int size){
 memset(NDS::ARM9BIOS,0,4096);memcpy(NDS::ARM9BIOS,bios_ntr_arm9,bios_ntr_arm9_len);
 memset(NDS::ARM7BIOS,0,16384);memcpy(NDS::ARM7BIOS,bios_ntr_arm7,bios_ntr_arm7_len);
 FILE* f=fopen("/bios9.bin","rb");if(f){fread(NDS::ARM9BIOS,1,4096,f);fclose(f);}
 f=fopen("/bios7.bin","rb");if(f){fread(NDS::ARM7BIOS,1,16384,f);fclose(f);}
 auto fw=SPI_Firmware::Firmware;memset(fw,0,262144);fw[0x1D]=0xFF;fw[0x20]=0xC0;fw[0x21]=0x7F;fw[0x36]=0x02;fw[0x37]=0x09;fw[0x38]=0xBF;fw[0x3B]=0x01;
 for(int user=0x3FE00;user<=0x3FF00;user+=256){fw[user]=5;fw[user+2]=7;fw[user+3]=1;fw[user+4]=1;fw[user+6]='P';fw[user+8]='l';fw[user+10]='a';fw[user+12]='y';fw[user+0x1A]=4;fw[user+0x64]=1;fw[user+0x70]=user==0x3FE00?0:1;}
 f=fopen("/firmware.bin","rb");if(f){fread(fw,1,262144,f);fclose(f);}
 return NDS::LoadROM(NDSCart::CartROM,size,"/game.sav",true);
}
void frame(int mask,int down,int x,int y){NDS::SetKeyMask(mask);if(down)NDS::TouchScreen(x,y);else NDS::ReleaseScreen();NDS::RunFrame();}
uint32_t* video(){auto f=GPU::FrontBuffer;memcpy(pixels,GPU::Framebuffer[f][0],256*192*4);memcpy(pixels+256*192,GPU::Framebuffer[f][1],256*192*4);for(auto &c:pixels)c=0xFF000000|((c&255)<<16)|(c&0xFF00)|((c>>16)&255);return pixels;}
int pullAudio(){return SPU::ReadOutput(audio,4096);}
int16_t* audioPtr(){return audio;}
void flushSave(){NDSCart::FlushSRAMFile();}
}
