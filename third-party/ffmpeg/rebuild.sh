#!/bin/sh
# Invoke from an empty directory with the path to the extracted, unmodified sources.
set -eu
src=$(realpath "$1")
case "$2" in
  linux) set -- ;;
  windows) set -- --enable-cross-compile --target-os=mingw32 --arch=x86_64 \
    --cross-prefix=x86_64-w64-mingw32- --cc=x86_64-w64-mingw32-gcc-posix --extra-ldflags=-static ;;
  *) echo "Usage: sh rebuild.sh /path/to/ffmpeg-9.1 linux|windows" >&2; exit 2 ;;
esac
"$src/configure" "$@" \
  --disable-autodetect --disable-network --disable-doc --disable-debug --disable-x86asm \
  --disable-everything --disable-ffplay --disable-ffprobe --enable-ffmpeg --enable-small \
  --enable-protocol=file,pipe \
  --enable-demuxer=wav,aiff,flac,ogg,mp3,aac,mov,matroska,pcm_f32le \
  --enable-parser=aac,flac,mpegaudio,opus,vorbis \
  --enable-decoder=aac,aac_latm,alac,flac,vorbis,opus,mp3,mp3float,pcm_u8,pcm_s8,pcm_s16be,pcm_s16le,pcm_s24be,pcm_s24le,pcm_s32be,pcm_s32le,pcm_f32be,pcm_f32le,pcm_f64be,pcm_f64le \
  --enable-muxer=wav,pcm_f32le,flac,adts,ipod --enable-encoder=pcm_f32le,pcm_s16le,pcm_s24le,flac,aac \
  --enable-filter=aresample,asetrate,atempo,adeclick,adeclip,afftdn,adynamicequalizer,afreqshift,aphaseshift,alimiter,acompressor,agate,deesser,asplit,amix,pan,asubboost,flanger,highpass,lowpass,volume,anull
make -j "${JOBS:-8}"
