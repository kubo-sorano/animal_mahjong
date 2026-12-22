#!/usr/bin/env bash
# Distinct original synthesized fallback voices. Device voice synthesis is preferred.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p web/audio
clip() {
  local char="$1" kind="$2" phrase="$3" voice="$4" pitch="$5" tempo="$6"
  ffmpeg -nostdin -hide_banner -loglevel error -y -f lavfi -i "flite=text='$phrase':voice=$voice" \
   -af "silenceremove=start_periods=1:start_duration=0.012:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_duration=0.012:start_threshold=-45dB,areverse,asetrate=$pitch,aresample=24000,atempo=$tempo,highpass=f=90,acompressor=threshold=0.1:ratio=2:attack=5:release=50:makeup=2,alimiter=limit=0.8,apad=pad_dur=0.05" \
   -ar 24000 -ac 1 -c:a libmp3lame -b:a 64k "web/audio/$char-$kind.mp3"
}
# Tanaka uses separately generated native Japanese VOICEVOX Nemo clips; do not overwrite them.
# Amara: relaxed lower female voice. Meilin: brighter female voice.
for char in amara meilin; do
 case "$char" in
  amara) voice=slt; pitch=14700; tempo=1.07;;
  meilin) voice=slt; pitch=17900; tempo=1.10;;
 esac
 clip "$char" ron 'Ron!' "$voice" "$pitch" "$tempo"
 clip "$char" chance 'Ron chance!' "$voice" "$pitch" "$tempo"
 clip "$char" tsumo 'Tsoo moe!' "$voice" "$pitch" "$tempo"
 clip "$char" riichi 'Ree chee!' "$voice" "$pitch" "$tempo"
 clip "$char" pon 'Pohn!' "$voice" "$pitch" "$tempo"
 clip "$char" chi 'Chee!' "$voice" "$pitch" "$tempo"
 clip "$char" kan 'Kahn!' "$voice" "$pitch" "$tempo"
done
