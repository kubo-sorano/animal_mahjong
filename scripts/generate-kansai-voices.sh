#!/usr/bin/env bash
# Original, English-phonetic Kansai callouts using the included male Flite voice.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p web/audio
voice() {
  ffmpeg -nostdin -hide_banner -loglevel error -y -f lavfi -i "flite=text='$2':voice=rms" \
    -af 'silenceremove=start_periods=1:start_duration=0.012:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_duration=0.012:start_threshold=-45dB,areverse,highpass=f=90,acompressor=threshold=0.1:ratio=2:attack=5:release=50:makeup=2,atempo=1.13,alimiter=limit=0.8,apad=pad_dur=0.05' \
    -ar 24000 -ac 1 -c:a libmp3lame -b:a 64k "web/audio/kansai-$1.mp3"
}
voice ron 'Ron ya deh!'
voice chance 'Ron deh kee roo deh!'
voice tsumo 'Tsoo motta deh!'
voice riichi 'Ree chee ya deh!'
voice pon 'Pohn soo roo deh!'
voice chi 'Chee soo roo deh!'
voice kan 'Kahn ya deh!'
