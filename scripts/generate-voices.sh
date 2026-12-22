#!/usr/bin/env bash
# Original short callouts made from the included English Flite synthesizer.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p web/audio
voice() {
  ffmpeg -nostdin -hide_banner -loglevel error -y -f lavfi -i "flite=text='$2':voice=rms" \
    -af 'silenceremove=start_periods=1:start_duration=0.012:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_duration=0.012:start_threshold=-45dB,areverse,highpass=f=100,acompressor=threshold=0.1:ratio=2:attack=5:release=50:makeup=2,alimiter=limit=0.8,apad=pad_dur=0.07' \
    -ar 24000 -ac 1 -c:a libmp3lame -b:a 48k "web/audio/$1.mp3"
}
voice ron 'Ron!'
voice chance 'Ron chance!'
voice tsumo 'Tsoo moe!'
voice riichi 'Ree chee!'
voice pon 'Pohn!'
voice chi 'Chee!'
voice kan 'Kahn!'
