# Contrat front ↔ API (source de vérité pour le back)

Ce document remplace §7 de `CLAUDE.md` pour tout ce qui touche au front. Le front est `web/public/riviera/index.html` (+ `three.min.js` servi à côté). **Ne modifie pas le front** : c'est au back de produire exactement ces formats.

## Modes du front

| URL | Comportement |
|---|---|
| `/riviera/index.html` (ou `/`) | Appelle `GET /api/tables`. Si ça répond : mode **api** (joueur humain). Sinon : **démo locale** (moteurs + bots dans le navigateur, solde fictif). |
| `?mode=local` | Force la démo locale. |
| `/watch/{game}/{runId}` ou `?mode=watch&game=bj\|bacc\|poker&run=…` | Mode **spectateur** pour Byte : pas d'intro, pas de contrôles, caméra sur la table, badge « En direct ». Appelle `GET /api/runs/{runId}` pour trouver la table. |
| `?api=https://…` | Base de l'API si elle est sur une autre origine (sinon même origine). |
| `?intro=0` | Saute l'écran d'intro (debug). |

`/watch/{game}/{runId}` doit servir **ce même `index.html`** avec :
- `Content-Type: text/html`
- `Content-Security-Policy: frame-ancestors https://app.bytearena.fun`
- `three.min.js` : le front essaie l'URL relative, puis `/riviera/three.min.js`, puis le CDN. Garde donc le fichier dans `web/public/riviera/`.
- Vérifier avec `curl -sS -D- -o /dev/null https://<domaine>/watch/bj/<run>`.

## Endpoints attendus

Toutes les requêtes du front utilisent `credentials: 'include'` (cookie de session). CORS : autoriser l'origine du site avec credentials.

| Méthode | Route | Réponse |
|---|---|---|
| GET | `/api/tables` | `[{ "id": "bj-1", "game": "bj" }, { "id": "bacc-1", "game": "bacc" }, { "id": "pk-1", "game": "poker" }]` (ou `{ "tables": [...] }`). Le front prend la première table de chaque jeu. |
| GET | `/api/runs/{runId}` | `{ "tableId": "bj-1", "game": "bj", "seat": 2 }` |
| GET | `/api/session` | `{ "peer": "<id joueur>", "name": "Wiliams", "chips": 1234.5 }` ou 401 si non connecté. |
| GET | `/api/tables/{id}/view?since={seq}` | Un **snapshot** (format ci-dessous), ou `204` si rien de nouveau depuis `seq`. Le front interroge toutes les 800 ms (4 s si le SSE est ouvert). |
| GET | `/api/tables/{id}/stream` | Server-Sent Events. Chaque événement : `event: snap` (ou message par défaut), `data: <snapshot JSON>`. **Un événement par changement d'état** (le front anime la différence entre deux snapshots). |
| POST | `/api/tables/{id}/act` | Corps `{ "game": "bj"\|"bacc"\|"poker", ...action }`. Réponse : un snapshot (facultatif) ou `{ "error": "message lisible en français" }` avec 4xx. 401 si non connecté. |
| GET | `/buy` | Page d'achat de CHIP (Pollar + Phantom). Le menu « Acheter des CHIP » y redirige. |
| GET | `/login?next=<url>` | Page de connexion (SIWS via Pollar ou Phantom). Redirige vers `next`. |

## Snapshot (enveloppe commune)

```json
{
  "seq": 1042,
  "game": "bj",
  "S": { "...": "état du jeu, format ci-dessous" },
  "a": { "k": "card" },
  "names": { "<peer ou by>": "Nom affiché", "byte:run_123": "Byte" },
  "humans": 2,
  "me": { "peer": "<id>", "chips": 980.5, "hole": "Ab" },
  "fair": { "commit": "9f3a…", "slot": 312345678, "seed": null, "commitTx": "5Kx…", "revealTx": null, "commitUrl": "https://explorer.solana.com/tx/…?cluster=devnet", "revealUrl": null, "verifyUrl": "https://<site>/verify?table=bj-1&shoe=12", "note": "Sabot n°12 engagé au slot 312345678" }
}
```
- `seq` strictement croissant par table.
- `me` seulement si la requête est authentifiée. `me.chips` = solde CHIP on-chain du joueur (le front l'affiche tel quel). `me.hole` = ses 2 cartes au poker (main en cours).
- `a.k` = l'événement qui a produit ce snapshot (liste par jeu ci-dessous), pour les animations et annonces.
- Les noms : `seat.o` est l'identifiant du joueur à la place (peer). Les bots s'écrivent `"bot:Le Prof"` (le nom affiché est après `bot:`). Les agents Byte : un `o` à toi, et son nom dans `names`.

### Encodage des cartes
Une carte = un caractère de `ALPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"`.
`index = ALPH.indexOf(c)`, rang = `["A","2","3","4","5","6","7","8","9","10","J","Q","K"][index % 13]`, couleur = `"SHDC"[floor(index / 13)]`. `?` = carte face cachée.

## Blackjack — `S`

```json
{
  "seq": 1042, "round": 37, "mode": "fast",
  "phase": "betting|deal|ins|play|dealer|settle|done|shuffle",
  "seats": [
    { "o": "bot:Le Prof", "by": null, "b": [25, 0, 0],
      "h": [ { "c": "Kb", "bet": 25, "d": 0, "r": "", "sp": 0, "dbl": 0 } ],
      "sr": null, "stk": 25, "paid": 0, "rdy": 1, "ins": 0, "id": "",
      "g": { "a": "stand", "best": "stand", "ok": 1 } }
  ],
  "dl": "K?", "turn": [0, 0], "tl": 24, "cd": -1, "shoe": 280, "cut": 70, "sd": 1,
  "rc": 3, "q": { "bot:Le Prof": [12, 12], "<peer Byte>": [9, 11] }
}
```
- 5 places. `b` = [mise principale, Paires, 21+3]. `h` jusqu'à 5 mains. `r` : `bj|win|push|lose|bust|sur|em` après règlement (`sur` = abandon, `em` = even money).
- `sr` = résultat des side bets `[Paires, 21+3]` : `-1` pas de mise, `0` perdu, `n` = multiplicateur gagné.
- `stk` = total misé par la place sur la donne, `paid` = total rendu (mise comprise).
- `ins` = montant de l'assurance ; `id` = décision d'assurance : `""` en attente, `"ins"`, `"no"`, `"em"`.
- `g` = dernière décision notée par le correcteur : `a` et `best` ∈ `hit|stand|dbl|split|sur|ins|noins|even`, `ok` 0/1.
- `rc` = compte Hi-Lo courant (cartes visibles) ; le front calcule le compte vrai avec `shoe`.
- `q` = qualité cumulée par joueur `[décisions conformes, total]`.
- `a.k` : `bet, clr, start (ns:1 si nouveau sabot), card, side, ins, reveal, act, split, sur, settle, clear (sh:1 si mélange), burn, mode`.

**Actions** (`POST …/act` avec `game:"bj"`) :
`{a:"bet",s,k,amt}` (k: 0 mise, 1 Paires, 2 21+3 ; amt ∈ 1,5,25,100,500,1000) · `{a:"clr"}` · `{a:"deal"}` (= prêt) · `{a:"mode",m:"fast"|"real"}` · `{a:"hit"|"stand"|"dbl"|"split"|"sur"}` · `{a:"ins"|"noins"|"even"}`.

## Baccara — `S`

```json
{
  "seq": 88, "round": 12, "phase": "betting|deal|done", "nc": 0,
  "seats": [ { "o": "bot:Le Prof", "by": null, "b": [0, 25, 0, 0, 0, 0, 0], "stk": 25, "paid": 0, "rdy": 1,
               "g": { "a": "Banker", "best": "Banker", "ok": 1 } } ],
  "p": "Ac?", "k": "Kd", "pr": 2, "kr": 0,
  "res": { "w": "B", "pt": 5, "kt": 7, "pn": 0, "kn": 0, "pp": 0, "bp": 0 },
  "cd": -1, "shoe": 380,
  "hist": [ { "w": "B", "pt": 5, "kt": 7, "pp": 0, "bp": 0, "n": 0 } ],
  "q": { "bot:Le Prof": [10, 10] }
}
```
- `b` = [Player, Banker, Égalité, Paire Player, Paire Banker, Dragon Player, Dragon Banker].
- `p` / `k` = cartes Player / Banker dans l'ordre de tirage (`?` tant qu'elle n'est pas révélée si tu veux cacher aux agents). `pr` / `kr` = nombre de cartes **révélées** (le front fait la révélation au ralenti quand ce nombre augmente).
- `res` seulement après résolution. `hist` = 200 derniers coups (les roads sont calculées par le front).
- `g.a` / `g.best` = libellés : `Player, Banker, Égalité, Paire Player, Paire Banker, Dragon Player, Dragon Banker`.
- `a.k` : `bet, clr, start, card, sq (w:"p"|"k"), settle, clear, mode`.

**Actions** : `{a:"bet",s,k,amt}` (k 0..6) · `{a:"clr"}` · `{a:"deal"}` · `{a:"comm",nc:0|1}`.

## Poker — `S`

```json
{
  "seq": 501, "host": "", "hand": 14, "phase": "idle|pre|flop|turn|river|show",
  "btn": 2, "board": "AbKc7", "pot": 60, "cur": 10, "minR": 8, "turn": 3, "tl": 18,
  "need": [3, 4], "cd": -1,
  "seats": [ { "o": "bot:Le Requin", "by": null, "sid": "x7k2", "stack": 340, "bet": 10, "tot": 30,
               "st": "in", "show": "", "act": "Relance à 10", "ak": 7, "win": 0, "buy": 400, "out": 0,
               "hole": "Qh", "eq": 0.43 } ]
}
```
- 6 places. `st` : `""|in|fold|allin|leave`. `act` = texte de la dernière action (affiché sous le nom). `ak` incrémenté à chaque action (déclenche l'animation du personnage).
- `show` = cartes montrées à l'abattage.
- `hole` = **hole-cam** pour les spectateurs : les 2 cartes du joueur. Règle : ne l'envoie que si **aucun humain n'est assis** à la table, sinon seulement à l'abattage (dans `show`). Le joueur authentifié reçoit ses propres cartes dans `me.hole`.
- `eq` = probabilité de gagner (0 à 1) de chaque joueur encore en jeu, calculée côté serveur. Facultatif : si absent et que les cartes sont connues, le front la calcule.
- `a.k` : `sit (s), act (s), deal, street, turn, win, end, leave, clr`.

**Actions** : `{a:"sit",amt}` · `{a:"stand"}` · `{a:"fold"|"check"|"call"|"allin"}` · `{a:"raise",to}` (`to` = montant total de la mise du joueur sur la rue).

## Démo locale (sans API)

Le front embarque ses propres moteurs et bots (Le Prof, Le Compteur, Le Flambeur au blackjack ; Le Prof, La Superstitieuse, Le Martingale au baccara ; Le Roc, Le Requin, Le Touriste, La Calculatrice au poker). Ils servent de **référence de comportement** pour les bots serveur et de repli si l'API tombe pendant une démo.
