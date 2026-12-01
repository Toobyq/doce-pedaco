# Como refazer o vídeo e os áudios

Tudo parte de `../roteiro-video.json` (uma cena por item: tela, chamada, título, narração).

1. **Ferramentas** (numa pasta temporária, fora do projeto): `npm i puppeteer-core@23`; usa o Google Chrome instalado no Mac.
2. **Tela nova do celular** (opcional): sirva o projeto (`python3 -m http.server 8765 --bind 127.0.0.1`) e rode
   `node capturar.mjs http://127.0.0.1:8765 ../telas/<nome>.jpg` (ajuste os passos dentro do script).
3. **Narração**: monte `itens.json` (`[{"nome":"cena0","texto":"..."}]`) e rode `python3 chirp.py itens.json voz/`.
   Voz pt-BR-Chirp3-HD-Achernar. A chave do Google fica em `~/.config/doce-pedaco/google-tts.key`, **nunca** no projeto.
4. **Quadros**: `node quadros.mjs "<raiz do projeto>" quadros/` (1920×1080, um por cena).
5. **Vídeo**: para cada cena, imagem + áudio com 0,45 s de respiro e fade de 0,35 s (ffmpeg), depois `concat`.
   O comando usado está no histórico do HANDOFF (sessão de 30/11/2026).
6. **Obrigatório no fim**: `-c:v libx264 -profile:v high -pix_fmt yuv420p -movflags +faststart`.
   Sem o `yuv420p`, o filtro de fade deixa o vídeo em 4:4:4, que **não toca no iPhone/Safari** (aconteceu em 01/12).
   Confira: `ffprobe -v error -select_streams v -show_entries stream=profile,pix_fmt -of compact video.mp4` → `High` e `yuv420p`.
