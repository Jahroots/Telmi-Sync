# App TelmiSync pour Onion (Miyoo Mini Plus)

TelmiSync télécharge sur la Miyoo les packs préparés par la passerelle Telmi (dossier `gateway/`), par le
Wi-Fi, sans passer par l'ordinateur. Les histoires vont dans `/mnt/SDCARD/Stories/`, là où l'app
Telmi Story Teller les lit.

C'est un simple script shell lancé dans le terminal d'Onion (comme l'app de mise à jour d'Onion) : rien à
compiler.

## Installation

1. Copier le dossier `TelmiSync` dans `/mnt/SDCARD/App/` (par la carte SD ou par SSH, voir plus bas).
2. Copier `telmisync.conf.example` en `telmisync.conf` dans le même dossier et le remplir :
   l'adresse de la passerelle sur le réseau local, son adresse publique, et le `GATEWAY_TOKEN`.
3. Pour l'adresse publique (HTTPS), ajouter le fichier de certificats `cacert.pem` dans le même dossier.
   Onion n'en fournit pas. Le télécharger depuis l'ordinateur : `curl -o cacert.pem https://curl.se/ca/cacert.pem`.

Par SSH (identifiant `onion`, voir la documentation d'Onion) :

```sh
rsync -rtv --rsync-path=/mnt/SDCARD/.tmp_update/bin/rsync onion/TelmiSync/ onion@<IP-de-la-Miyoo>:/mnt/SDCARD/App/TelmiSync/
```

## Utilisation

1. Activer le Wi-Fi dans les réglages d'Onion (Settings > Wi-Fi). Préférer le réseau principal de la box en
   2.4 GHz : ni le réseau invité, ni un répéteur qui a son propre serveur DHCP.
2. Lancer **Telmi Sync** dans les Apps.
3. Choisir « Install all new and updated », ou un pack précis.

Chaque pack porte un état : `[NEW]` (pas encore installé), `[UPDATE]` (le livre a changé dans
Audiobookshelf), `[OK]` (à jour ; le choisir le réinstalle).

## Comportement

- La passerelle est cherchée d'abord sur le réseau local (délai court), puis à l'adresse publique.
- En HTTPS, l'horloge de la Miyoo est réglée par `ntpdate` si elle est restée en 1970 (les certificats ne
  peuvent pas être vérifiés sinon).
- Un pack est téléchargé fichier par fichier dans `/mnt/SDCARD/.telmisync/` : un téléchargement interrompu
  reprend où il s'était arrêté. Le pack n'est déplacé dans `Stories/` qu'une fois complet et vérifié.
- Une histoire n'est jamais supprimée de la Miyoo par TelmiSync, même si son tag est retiré dans
  Audiobookshelf.
- Le jeton est lu depuis un fichier par `curl` : il n'apparaît pas dans la liste des processus. Il reste
  stocké en clair sur la carte SD : c'est un jeton propre à la passerelle, révocable sans toucher à
  Audiobookshelf.

## Fichiers

| Fichier | Rôle |
|---|---|
| `launch.sh` | lance `sync.sh` dans le terminal `st` d'Onion |
| `sync.sh` | la synchronisation |
| `telmisync.conf` | la configuration (à créer) |
| `cacert.pem` | certificats pour le HTTPS (à ajouter) |
| `installed.tsv` | créé par l'app : packs installés et leur version |
