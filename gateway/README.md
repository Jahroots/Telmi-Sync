# Passerelle Telmi (Raspberry Pi)

La passerelle tourne à côté d'Audiobookshelf (ABS). Elle génère à l'avance un pack Telmi pour chaque livre
ABS qui porte le tag `telmi`, avec le même code que Telmi Sync (`StoreBuild.js` : conversion MP3, découpage des
chapitres M4B, titres en synthèse vocale Piper). L'app **TelmiSync** de la Miyoo (dossier `onion/`) télécharge
ensuite ces packs par le Wi-Fi.

La clé API ABS ne quitte jamais le Pi : la Miyoo ne connaît que le jeton de la passerelle.

## Fonctionnement

- Toutes les `SYNC_INTERVAL_MINUTES` minutes, la passerelle liste les livres tagués dans toutes les
  bibliothèques de livres d'ABS.
- Un livre nouveau ou modifié (date `updatedAt`) est (re)construit dans `/data/.telmi/stories/`.
- Un livre dont le tag a été retiré est supprimé de la passerelle. Il n'est **jamais** effacé de la Miyoo.
- Un livre en échec est retenté au passage suivant (voir les journaux du conteneur).

## Configuration

| Variable | Obligatoire | Rôle |
|---|---|---|
| `ABS_URL` | oui | URL d'ABS vue depuis le conteneur, par exemple `http://audiobookshelf:80` |
| `ABS_API_KEY` | oui | Clé API ABS (Paramètres > Clés API), idéalement d'un utilisateur non administrateur qui a accès à la bibliothèque |
| `GATEWAY_TOKEN` | oui | Jeton que la Miyoo présente ; à générer avec `openssl rand -hex 32` |
| `TELMI_TAG` | non (`telmi`) | Tag ABS qui déclenche la génération. Le filtre est celui d'ABS (`filter=tags.<base64>`) : la correspondance est exacte, majuscules comprises |
| `SYNC_INTERVAL_MINUTES` | non (`15`) | Fréquence de passage |
| `PORT` | non (`8080`) | Port HTTP |

## Déploiement (Docker Compose)

Construire l'image sur le Pi, depuis la racine du dépôt :

```sh
docker build -f gateway/Dockerfile -t telmi-gateway .
```

Service à ajouter à côté d'ABS :

```yaml
services:
  telmi-gateway:
    image: telmi-gateway
    restart: unless-stopped
    environment:
      ABS_URL: http://audiobookshelf:80
      ABS_API_KEY: ${TELMI_ABS_API_KEY}
      GATEWAY_TOKEN: ${TELMI_GATEWAY_TOKEN}
    volumes:
      - ./telmi-gateway:/data   # sudo chown 1000:1000 ./telmi-gateway
    ports:
      - "8080:8080"             # accès depuis le réseau local
```

Les deux secrets vont dans le fichier `.env` du compose, pas dans le YAML.

Le conteneur tourne avec l'utilisateur `node` (uid 1000). Un dossier de l'hôte monté sur `/data` doit lui
appartenir, sinon la passerelle s'arrête avec `EACCES: permission denied, mkdir '/data/.telmi/bin'` :

```sh
sudo chown -R 1000:1000 ./telmi-gateway
```

Un volume nommé (`telmi-data:/data`) n'a pas ce souci.

## Accès public (Cloudflare Zero Trust)

Dans le tableau de bord Zero Trust, ajouter au tunnel existant un **nom d'hôte public**, par exemple
`telmi.example.com`, qui pointe vers `http://localhost:8080` (si `cloudflared` tourne directement sur le Pi)
ou `http://telmi-gateway:8080` (s'il tourne en conteneur sur le même réseau).

Si ce nom d'hôte est protégé par une application Cloudflare Access, créer un **jeton de service** et le
renseigner dans la configuration de l'app Miyoo (`CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`).

## API

Toutes les routes sauf `/health` exigent l'en-tête `Authorization: Bearer <GATEWAY_TOKEN>`. Les réponses sont en
texte séparé par des tabulations, lisibles par un script shell sur la Miyoo.

| Route | Réponse |
|---|---|
| `GET /health` | `ok` |
| `GET /packs` | une ligne par pack : `uuid`, `version`, `octets`, `dossier`, `titre` |
| `GET /packs/<uuid>/manifest` | une ligne par fichier : `index`, `octets`, `chemin relatif` |
| `GET /packs/<uuid>/files/<index>` | le fichier (en-tête `Range: bytes=N-` accepté pour reprendre un téléchargement) |

## Tests

```sh
node --test gateway/
```

Les tests utilisent un faux serveur ABS et un faux constructeur de packs. La construction réelle
(`StoreBuild.js`, ffmpeg, Piper) se vérifie sur le Pi.
