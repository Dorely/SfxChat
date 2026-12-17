// SfxChat MIT. Uses unmodified BSD-licensed libogg/libvorbis and LGPL-2.1-licensed FluidSynth; see third-party notices.
#ifdef _WIN32
#include <windows.h>
#include <wincrypt.h>
#include <aclapi.h>
#include <sddl.h>
#include <fcntl.h>
#include <io.h>
#endif
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <string>
#include <algorithm>
#include <vorbis/vorbisenc.h>
#include <vorbis/vorbisfile.h>
#include <fluidsynth.h>

static int fail(const char* message) { fprintf(stderr, "%s\n", message); return 1; }
static bool page(ogg_page* p) {
    return fwrite(p->header, 1, p->header_len, stdout) == (size_t)p->header_len && fwrite(p->body, 1, p->body_len, stdout) == (size_t)p->body_len;
}
static int encode(double quality, double start=0, double length=0) {
    if (!(quality >= 0 && quality <= 10)) return fail("Vorbis quality must be between 0 and 10.");
    unsigned char h[44];
    if (fread(h, 1, 44, stdin) != 44 || memcmp(h,"RIFF",4) || memcmp(h+8,"WAVEfmt ",8) || memcmp(h+36,"data",4)) return fail("Expected canonical PCM WAV input.");
    auto u16 = [&](int p) { return unsigned(h[p]) | (unsigned(h[p+1]) << 8); };
    auto u32 = [&](int p) { return unsigned(h[p]) | (unsigned(h[p+1]) << 8) | (unsigned(h[p+2]) << 16) | (unsigned(h[p+3]) << 24); };
    unsigned channels = u16(22), rate = u32(24), remaining = u32(40);
    if (u16(20)!=1 || u16(34)!=16 || channels<1 || channels>2 || rate<8000 || rate>192000 || remaining>64*1024*1024 || remaining%(channels*2)) return fail("Vorbis export supports mono/stereo PCM, 8-192 kHz, up to 64 MiB. Use original or WAV for other channel counts.");
    if (!(start>=0 && length>=0 && start+length<=remaining/(channels*2)) ||
        start!=unsigned(start) || length!=unsigned(length) || (start && !length))
        return fail("Vorbis loop must use whole frames within the input.");
    vorbis_info info; vorbis_info_init(&info);
    // libvorbis takes VBR quality on a 0-1 scale; the familiar -q 0-10 scale is ten times it.
    if (vorbis_encode_init_vbr(&info,channels,rate,(float)(quality/10))) { vorbis_info_clear(&info); return fail("Vorbis initialization failed."); }
    char tag[64]; snprintf(tag,sizeof tag,"SfxChat libvorbis 1.3.7 quality %g",quality);
    vorbis_comment comment; vorbis_comment_init(&comment); vorbis_comment_add_tag(&comment,"ENCODER",tag);
    if(length>0) {
        char first[16], count[16];
        snprintf(first,sizeof first,"%u",unsigned(start));
        snprintf(count,sizeof count,"%u",unsigned(length));
        vorbis_comment_add_tag(&comment,"LOOPSTART",first);
        vorbis_comment_add_tag(&comment,"LOOPLENGTH",count);
    }
    vorbis_dsp_state dsp; vorbis_analysis_init(&dsp,&info);
    vorbis_block block; vorbis_block_init(&dsp,&block);
    ogg_stream_state stream; ogg_stream_init(&stream,1);
    ogg_packet a,b,c,packet; ogg_page output;
    vorbis_analysis_headerout(&dsp,&comment,&a,&b,&c);
    ogg_stream_packetin(&stream,&a); ogg_stream_packetin(&stream,&b); ogg_stream_packetin(&stream,&c);
    bool ok=true;
    while (ogg_stream_flush(&stream,&output)) ok = page(&output) && ok;
    std::vector<short> samples(1024*channels);
    bool ended=false;
    while (ok && !ended) {
        unsigned frames = remaining / (channels*2); if (frames>1024) frames=1024;
        if (frames) {
            if (fread(samples.data(),channels*2,frames,stdin)!=frames) { ok=false; break; }
            float** pcm=vorbis_analysis_buffer(&dsp,frames);
            for(unsigned f=0;f<frames;f++) for(unsigned ch=0;ch<channels;ch++) pcm[ch][f]=samples[f*channels+ch]/32768.f;
            remaining-=frames*channels*2;
        } else ended=true;
        vorbis_analysis_wrote(&dsp,frames);
        while(vorbis_analysis_blockout(&dsp,&block)==1) {
            vorbis_analysis(&block,nullptr); vorbis_bitrate_addblock(&block);
            while(vorbis_bitrate_flushpacket(&dsp,&packet)) {
                ogg_stream_packetin(&stream,&packet);
                while(ogg_stream_pageout(&stream,&output)) ok=page(&output)&&ok;
            }
        }
    }
    ogg_stream_clear(&stream); vorbis_block_clear(&block); vorbis_dsp_clear(&dsp); vorbis_comment_clear(&comment); vorbis_info_clear(&info);
    return ok && !fflush(stdout) ? 0 : fail("Truncated PCM or output write failed.");
}
struct Memory { const unsigned char* data; size_t size, at; };
static size_t memoryRead(void* out, size_t size, size_t count, void* source) {
    auto* m = (Memory*)source; size_t n = size && count ? (std::min)(count, (m->size - m->at) / size) : 0;
    memcpy(out, m->data + m->at, n * size); m->at += n * size; return n;
}
static int memorySeek(void* source, ogg_int64_t offset, int whence) {
    auto* m = (Memory*)source; ogg_int64_t base = whence == SEEK_SET ? 0 : whence == SEEK_CUR ? (ogg_int64_t)m->at : (ogg_int64_t)m->size;
    if (base + offset < 0 || base + offset > (ogg_int64_t)m->size) return -1;
    m->at = (size_t)(base + offset); return 0;
}
static long memoryTell(void* source) { return (long)((Memory*)source)->at; }
// Decodes an Ogg Vorbis file from stdin to a canonical 32-bit float WAV on stdout. Every
// chained link must share one rate and channel count; sizes match the editing bounds.
static int decode() {
    std::vector<unsigned char> bytes; unsigned char block[65536]; size_t n;
    while ((n = fread(block, 1, sizeof block, stdin))) { bytes.insert(bytes.end(), block, block + n); if (bytes.size() > 64u*1024*1024) return fail("Ogg Vorbis input exceeds 64 MiB."); }
    Memory memory{bytes.data(), bytes.size(), 0};
    OggVorbis_File file; ov_callbacks callbacks{memoryRead, memorySeek, nullptr, memoryTell};
    if (ov_open_callbacks(&memory, &file, nullptr, 0, callbacks)) return fail("Not an Ogg Vorbis file.");
    vorbis_info* info = ov_info(&file, -1);
    int channels = info->channels; long rate = info->rate;
    for (int link = 0; link < ov_streams(&file); link++) { vorbis_info* l = ov_info(&file, link); if (l->channels != channels || l->rate != rate) { ov_clear(&file); return fail("Chained Ogg Vorbis links with different rates or channel counts are unsupported."); } }
    if (channels < 1 || channels > 8 || rate < 8000 || rate > 192000) { ov_clear(&file); return fail("Ogg Vorbis decoding supports 1-8 channels at 8-192 kHz."); }
    std::vector<float> samples;
    for (int link; ;) {
        float** pcm; long frames = ov_read_float(&file, &pcm, 4096, &link);
        if (frames == OV_HOLE) continue;
        if (frames < 0) { ov_clear(&file); return fail("Ogg Vorbis data is damaged."); }
        if (!frames) break;
        for (long f = 0; f < frames; f++) for (int ch = 0; ch < channels; ch++) samples.push_back(pcm[ch][f]);
        if (samples.size() * 4 > 192u*1024*1024) { ov_clear(&file); return fail("Decoded Ogg Vorbis audio exceeds 192 MiB."); }
    }
    ov_clear(&file);
    if (samples.empty()) return fail("Ogg Vorbis file contains no audio.");
    unsigned data = (unsigned)(samples.size() * 4), align = channels * 4;
    unsigned char h[44]; memcpy(h, "RIFF", 4); memcpy(h + 8, "WAVEfmt ", 8); memcpy(h + 36, "data", 4);
    auto put16 = [&](int p, unsigned v) { h[p] = v & 255; h[p+1] = (v >> 8) & 255; };
    auto put32 = [&](int p, unsigned v) { for (int i = 0; i < 4; i++) h[p+i] = (v >> (8*i)) & 255; };
    put32(4, 36 + data); put32(16, 16); put16(20, 3); put16(22, channels); put32(24, (unsigned)rate); put32(28, (unsigned)rate * align); put16(32, align); put16(34, 32); put32(40, data);
    bool ok = fwrite(h, 1, 44, stdout) == 44 && fwrite(samples.data(), 4, samples.size(), stdout) == samples.size();
    return ok && !fflush(stdout) ? 0 : fail("Output write failed.");
}
#ifdef _WIN32
// Windows-only: DPAPI discovery protection, private directory DACLs and the installer's user PATH entry.
// Linux relies on a 0700 directory and the package's /usr/bin link instead.
static int protect(bool decrypt) {
    std::vector<unsigned char> bytes; unsigned char block[4096]; size_t n;
    while((n=fread(block,1,sizeof(block),stdin))) { bytes.insert(bytes.end(),block,block+n); if(bytes.size()>65536) return fail("Discovery data too large."); }
    DATA_BLOB in{(DWORD)bytes.size(),bytes.data()}, out{};
    BOOL ok=decrypt ? CryptUnprotectData(&in,nullptr,nullptr,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&out)
                    : CryptProtectData(&in,L"SfxChat local bridge",nullptr,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&out);
    if(!ok) return fail("Windows could not protect/unprotect bridge discovery.");
    bool written=fwrite(out.pbData,1,out.cbData,stdout)==out.cbData;
    SecureZeroMemory(out.pbData,out.cbData); LocalFree(out.pbData);
    return written ? 0 : fail("Discovery write failed.");
}
static int secureDirectory(wchar_t* path) {
    HANDLE token; if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token)) return fail("Cannot resolve current Windows user.");
    DWORD size=0; GetTokenInformation(token,TokenUser,nullptr,0,&size); std::vector<unsigned char> data(size);
    if(!GetTokenInformation(token,TokenUser,data.data(),size,&size)) { CloseHandle(token); return fail("Cannot resolve user SID."); }
    CloseHandle(token); LPWSTR sid=nullptr;
    if(!ConvertSidToStringSidW(((TOKEN_USER*)data.data())->User.Sid,&sid)) return fail("Cannot format user SID.");
    std::wstring sddl=L"D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;"; sddl+=sid; sddl+=L")"; LocalFree(sid);
    PSECURITY_DESCRIPTOR descriptor=nullptr;
    if(!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(),SDDL_REVISION_1,&descriptor,nullptr)) return fail("Cannot create private ACL.");
    BOOL present,defaulted; PACL acl; GetSecurityDescriptorDacl(descriptor,&present,&acl,&defaulted);
    DWORD error=SetNamedSecurityInfoW(path,SE_FILE_OBJECT,DACL_SECURITY_INFORMATION|PROTECTED_DACL_SECURITY_INFORMATION,nullptr,nullptr,acl,nullptr);
    LocalFree(descriptor); return error==ERROR_SUCCESS ? 0 : fail("Cannot restrict bridge discovery directory.");
}
// Keep the existing registry value type, entry spelling and empty PATH segments.
static int updatePath(const wchar_t* directory, bool remove) {
    HKEY environment, ownership;
    if (RegCreateKeyExW(HKEY_CURRENT_USER,L"Environment",0,nullptr,0,KEY_QUERY_VALUE|KEY_SET_VALUE,nullptr,&environment,nullptr)!=ERROR_SUCCESS) return fail("Cannot open user environment.");
    if (RegCreateKeyExW(HKEY_CURRENT_USER,L"Software\\SfxChat",0,nullptr,0,KEY_QUERY_VALUE|KEY_SET_VALUE,nullptr,&ownership,nullptr)!=ERROR_SUCCESS) { RegCloseKey(environment); return fail("Cannot open installation record."); }
    auto read = [](HKEY key,const wchar_t* name,std::wstring& value,DWORD& type) {
        DWORD bytes=0;
        LSTATUS error=RegGetValueW(key,nullptr,name,RRF_RT_REG_SZ|RRF_RT_REG_EXPAND_SZ|RRF_NOEXPAND,&type,nullptr,&bytes);
        if(error==ERROR_FILE_NOT_FOUND) { type=REG_EXPAND_SZ; return true; }
        if(error!=ERROR_SUCCESS) return false;
        std::vector<wchar_t> buffer(bytes/sizeof(wchar_t)+1,0);
        if(RegGetValueW(key,nullptr,name,RRF_RT_REG_SZ|RRF_RT_REG_EXPAND_SZ|RRF_NOEXPAND,&type,buffer.data(),&bytes)!=ERROR_SUCCESS) return false;
        value=buffer.data(); return true;
    };
    std::wstring path,owned,target=directory; DWORD pathType,ownedType;
    if(!read(environment,L"Path",path,pathType) || !read(ownership,L"AgentPath",owned,ownedType)) { RegCloseKey(ownership); RegCloseKey(environment); return fail("Cannot read user PATH safely."); }
    std::vector<std::wstring> parts; size_t offset=0;
    if(!path.empty()) do { size_t end=path.find(L';',offset); if(end==std::wstring::npos) end=path.size(); parts.push_back(path.substr(offset,end-offset)); offset=end+1; } while(offset<=path.size());
    auto same = [](const std::wstring& a,const std::wstring& b) { return !_wcsicmp(a.c_str(),b.c_str()); };
    bool present=std::any_of(parts.begin(),parts.end(),[&](const auto& p){return same(p,target);});
    bool changed=false;
    if(remove && same(owned,target)) {
        parts.erase(std::remove_if(parts.begin(),parts.end(),[&](const auto& p){return same(p,target);}),parts.end()); changed=true;
    } else if(!remove && !present) {
        if(!owned.empty()) parts.erase(std::remove_if(parts.begin(),parts.end(),[&](const auto& p){return same(p,owned);}),parts.end());
        parts.push_back(target); changed=true;
    }
    DWORD error=ERROR_SUCCESS;
    if(changed) {
        std::wstring next; for(size_t i=0;i<parts.size();i++) { if(i) next+=L';'; next+=parts[i]; }
        error=RegSetValueExW(environment,L"Path",0,pathType,(const BYTE*)next.c_str(),(DWORD)((next.size()+1)*sizeof(wchar_t)));
        if(error==ERROR_SUCCESS) {
            if(remove) RegDeleteValueW(ownership,L"AgentPath");
            else error=RegSetValueExW(ownership,L"AgentPath",0,REG_SZ,(const BYTE*)target.c_str(),(DWORD)((target.size()+1)*sizeof(wchar_t)));
            DWORD_PTR result; SendMessageTimeoutW(HWND_BROADCAST,WM_SETTINGCHANGE,0,(LPARAM)L"Environment",SMTO_ABORTIFHUNG,2000,&result);
        }
    }
    RegCloseKey(ownership); RegCloseKey(environment); return error==ERROR_SUCCESS ? 0 : fail("Cannot update user PATH or installation record.");
}
#endif
// Arguments and paths are UTF-16 on Windows and native bytes elsewhere.
#ifdef _WIN32
typedef wchar_t pchar;
#define P(text) L##text
static std::string utf8(const wchar_t* value) {
    int size=WideCharToMultiByte(CP_UTF8,0,value,-1,nullptr,0,nullptr,nullptr);
    std::string text(size>0?size_t(size-1):0,'\0');
    if(size>0) WideCharToMultiByte(CP_UTF8,0,value,-1,&text[0],size,nullptr,nullptr);
    return text;
}
static FILE* openFile(const pchar* path,const pchar* mode) { return _wfopen(path,mode); }
static void removeFile(const pchar* path) { _wremove(path); }
static int rewindFile(FILE* file) { return _fseeki64(file,0,SEEK_SET); }
static bool same(const pchar* a,const char* b) { return utf8(a)==b; }
static double number(const pchar* text) { return _wtof(text); }
#else
typedef char pchar;
#define P(text) text
static std::string utf8(const char* value) { return value; }
static FILE* openFile(const pchar* path,const pchar* mode) { return fopen(path,mode); }
static void removeFile(const pchar* path) { remove(path); }
static int rewindFile(FILE* file) { return fseek(file,0,SEEK_SET); }
static bool same(const pchar* a,const char* b) { return !strcmp(a,b); }
static double number(const pchar* text) { return atof(text); }
#endif
// Renders a Standard MIDI File through a SoundFont bank to a 16-bit stereo WAV, offline and faster than realtime.
static void put32(unsigned char* p,unsigned v){ p[0]=v&255; p[1]=(v>>8)&255; p[2]=(v>>16)&255; p[3]=(v>>24)&255; }
static void put16(unsigned char* p,unsigned v){ p[0]=v&255; p[1]=(v>>8)&255; }
static void quietLog(int,const char*,void*) {}
// FluidSynth's player reports success for a file it could not open, which would otherwise render silence.
static bool readableMidi(const pchar* path) {
    FILE* file=openFile(path,P("rb"));
    if(!file) return false;
    unsigned char header[14];
    bool ok=fread(header,1,14,file)==14 && !memcmp(header,"MThd",4);
    fclose(file);
    return ok;
}
static void wavHeader(unsigned char* h,unsigned dataBytes) {
    memcpy(h,"RIFF",4); put32(h+4,36+dataBytes); memcpy(h+8,"WAVEfmt ",8); put32(h+16,16); put16(h+20,1); put16(h+22,2);
    put32(h+24,44100); put32(h+28,44100*4); put16(h+32,4); put16(h+34,16); memcpy(h+36,"data",4); put32(h+40,dataBytes);
}
static int renderMidi(const pchar* midi,const pchar* soundfont,const pchar* output,double seconds,double gain) {
    if(!(seconds>0.0) || seconds>7200.0) return fail("A positive clip length in seconds is required.");
    fluid_settings_t* settings=new_fluid_settings();
    if(!settings) return fail("Could not create synthesizer settings.");
    fluid_set_log_function(FLUID_WARN,quietLog,nullptr);
    fluid_set_log_function(FLUID_INFO,quietLog,nullptr);
    fluid_set_log_function(FLUID_DBG,quietLog,nullptr);
    fluid_settings_setnum(settings,"synth.sample-rate",44100.0);
    fluid_settings_setnum(settings,"synth.gain",gain);
    fluid_settings_setint(settings,"synth.reverb.active",1);
    fluid_settings_setint(settings,"synth.chorus.active",1);
    fluid_settings_setstr(settings,"player.timing-source","sample");
    fluid_synth_t* synth=new_fluid_synth(settings);
    fluid_player_t* player=nullptr; FILE* file=nullptr; const char* failure=nullptr;
    if(!synth) failure="Could not create the synthesizer.";
    else {
        fluid_synth_add_sfloader(synth,new_fluid_defsfloader(settings));
        if(fluid_synth_sfload(synth,utf8(soundfont).c_str(),1)==FLUID_FAILED) failure="Could not load the soundfont bank.";
    }
    if(!failure) {
        player=new_fluid_player(synth);
        if(!readableMidi(midi)) failure="Could not read the MIDI file.";
        else if(!player || fluid_player_add(player,utf8(midi).c_str())==FLUID_FAILED) failure="Could not read the MIDI file.";
    }
    if(!failure) {
        file=openFile(output,P("wb"));
        if(!file) failure="Could not create the WAV output.";
    }
    if(!failure) {
        unsigned char header[44]; memset(header,0,sizeof(header));
        if(fwrite(header,1,sizeof(header),file)!=sizeof(header)) failure="Could not write the WAV header.";
    }
    const unsigned frames=4096; std::vector<short> samples(frames*2); unsigned long long total=0;
    // Bound the render by the caller's musical length plus a fixed tail for reverb and chorus decay.
    // FluidSynth's player keeps reporting itself playing after the last event of a file we wrote, so
    // the player's own end is not a reliable length.
    unsigned long long limit=(unsigned long long)((seconds+2.0)*44100.0);
    const unsigned long long maximum=(unsigned long long)(44100.0*60.0*12.0);
    if(limit>maximum) failure="The MIDI clip exceeds the render limit.";
    else if(limit<frames) limit=frames;
    if(!failure && fluid_player_play(player)==FLUID_FAILED) failure="Could not start MIDI playback.";
    while(!failure && total<limit) {
        unsigned chunk=(unsigned)std::min<unsigned long long>(frames,limit-total);
        fluid_synth_write_s16(synth,(int)chunk,samples.data(),0,2,samples.data(),1,2);
        if(fwrite(samples.data(),sizeof(short),chunk*2,file)!=chunk*2) { failure="Could not write rendered audio."; break; }
        total+=chunk;
    }
    if(file) {
        if(!failure) {
            unsigned char header[44]; wavHeader(header,(unsigned)(total*4));
            if(rewindFile(file) || fwrite(header,1,sizeof(header),file)!=sizeof(header)) failure="Could not finalize the WAV output.";
        }
        fclose(file);
    }
    if(player) delete_fluid_player(player);
    if(synth) delete_fluid_synth(synth);
    delete_fluid_settings(settings);
    if(failure) { removeFile(output); return fail(failure); }
    return 0;
}
static int run(int argc,pchar** argv) {
    if(argc==2 && same(argv[1],"encode")) return encode(5);
    if(argc==3 && same(argv[1],"encode")) return encode(number(argv[2]));
    if(argc==5 && same(argv[1],"encode")) return encode(number(argv[2]),number(argv[3]),number(argv[4]));
    if(argc==6 && same(argv[1],"render-midi")) return renderMidi(argv[2],argv[3],argv[4],number(argv[5]),0.5);
    if(argc==7 && same(argv[1],"render-midi")) return renderMidi(argv[2],argv[3],argv[4],number(argv[5]),number(argv[6]));
    if(argc==2 && same(argv[1],"decode")) return decode();
#ifdef _WIN32
    if(argc==2 && same(argv[1],"protect")) return protect(false);
    if(argc==2 && same(argv[1],"unprotect")) return protect(true);
    if(argc==3 && same(argv[1],"secure-directory")) return secureDirectory(argv[2]);
    if(argc==3 && same(argv[1],"path-add")) return updatePath(argv[2],false);
    if(argc==3 && same(argv[1],"path-remove")) return updatePath(argv[2],true);
    return fail("Expected encode [QUALITY 0-10 [LOOPSTART LOOPLENGTH]], decode, render-midi MIDI BANK OUT SECONDS [GAIN], protect, unprotect, or secure-directory PATH.");
#else
    return fail("Expected encode [QUALITY 0-10 [LOOPSTART LOOPLENGTH]], decode, or render-midi MIDI BANK OUT SECONDS [GAIN].");
#endif
}
#ifdef _WIN32
int wmain(int argc,wchar_t** argv) {
    _setmode(_fileno(stdin),_O_BINARY); _setmode(_fileno(stdout),_O_BINARY);
    return run(argc,argv);
}
#else
int main(int argc,char** argv) { return run(argc,argv); }
#endif
