#!/usr/bin/env bash
# Produce original, local mascot renditions from our existing Japanese
# VOICEVOX Nemo callouts. Independently vary pitch, vocal tract color, tempo
# and spectral balance, rather than accelerating all speech equally.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for id in ren jack amara meilin priya lukas mateo isla; do
 case "$id" in
  ren)    formant=1.13; pitch=1.26; tempo=1.06; bright=1.2; warmth=0;;
  jack)   formant=1.06; pitch=1.15; tempo=.96; bright=-1.1; warmth=1.4;;
  amara)  formant=.99;  pitch=1.19; tempo=1.10; bright=2.0; warmth=-.8;;
  meilin) formant=1.18; pitch=1.39; tempo=.94; bright=-1.6; warmth=1.0;;
  priya)  formant=1.12; pitch=1.33; tempo=1.14; bright=1.7; warmth=.4;;
  lukas)  formant=1.24; pitch=1.47; tempo=.92; bright=.4; warmth=-.6;;
  mateo)  formant=.98;  pitch=1.08; tempo=.92; bright=-1.3; warmth=2.0;;
  isla)   formant=1.28; pitch=1.54; tempo=1.16; bright=1.1; warmth=-1.0;;
 esac
 rate=$(awk -v r="$formant" 'BEGIN {printf "%d", 24000*r}')
 shift=$(awk -v p="$pitch" -v r="$formant" 'BEGIN {printf "%.5f",p/r}')
 speed=$(awk -v p="$tempo" -v r="$formant" 'BEGIN {printf "%.5f",p/r}')
 for kind in ron chance tsumo riichi pon chi kan; do
  ffmpeg -nostdin -hide_banner -loglevel error -y -i "web/audio/ren-$kind.mp3" \
   -af "apad=pad_dur=0.05,asetrate=$rate,aresample=24000,rubberband=tempo=$speed:pitch=$shift:formant=preserved:pitchq=quality:transients=mixed,highpass=f=95,equalizer=f=380:t=q:w=0.7:g=$warmth,treble=g=$bright:f=3200,alimiter=limit=0.85:level=0,apad=pad_dur=0.04" \
   -ar 24000 -ac 1 -c:a pcm_s16le "$tmp/clip.wav"
  stats=$(ffmpeg -hide_banner -i "$tmp/clip.wav" -af volumedetect -f null - 2>&1)
  mean=$(awk '/mean_volume:/ {print $(NF-1)}' <<< "$stats")
  peak=$(awk '/max_volume:/ {print $(NF-1)}' <<< "$stats")
  gain=$(awk -v m="$mean" -v p="$peak" 'BEGIN {a=-19-m;b=-1.7-p;if(a>b)a=b;if(a>5)a=5;printf "%.2f",a}')
  ffmpeg -nostdin -hide_banner -loglevel error -y -i "$tmp/clip.wav" -af "volume=${gain}dB" \
   -ar 24000 -ac 1 -c:a libmp3lame -b:a 64k "web/audio/mascot-$id-$kind.mp3"
 done
done
