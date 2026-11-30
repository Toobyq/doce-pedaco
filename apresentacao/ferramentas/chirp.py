# Gera um áudio por item com a voz Chirp 3 HD (Achernar), pela API Text-to-Speech do Google.
# Uso: python3 chirp.py itens.json pasta_saida
#   itens.json = [{"nome": "cena0", "texto": "..."}]
# A chave fica em ~/.config/doce-pedaco/google-tts.key (nunca no projeto).
import base64, json, os, sys, urllib.request

itens = json.load(open(sys.argv[1]))
saida = sys.argv[2]
os.makedirs(saida, exist_ok=True)
chave = open(os.path.expanduser("~/.config/doce-pedaco/google-tts.key")).read().strip()

for it in itens:
    destino = os.path.join(saida, it["nome"] + ".mp3")
    if os.path.exists(destino):
        continue
    corpo = json.dumps({
        "input": {"text": it["texto"]},
        "voice": {"languageCode": "pt-BR", "name": "pt-BR-Chirp3-HD-Achernar"},
        "audioConfig": {"audioEncoding": "MP3", "sampleRateHertz": 24000},
    }).encode()
    req = urllib.request.Request("https://texttospeech.googleapis.com/v1/text:synthesize", data=corpo,
                                 headers={"Content-Type": "application/json", "X-Goog-Api-Key": chave})
    with urllib.request.urlopen(req, timeout=60) as r:
        audio = json.load(r)["audioContent"]
    open(destino, "wb").write(base64.b64decode(audio))
    print("ok", it["nome"])
