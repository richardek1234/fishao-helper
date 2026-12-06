# Fishao Helper

Osobná wiki + fishdex + profit radca pre [FISHAO](https://www.fishao.net). Čisto statická appka bez závislostí.

```sh
npm start              # lokálne: http://localhost:4747 (živé ceny z marketu)
npm run update-data    # znovu stiahne herné dáta aj ceny z wiki do public/data/
npm test
```

- `public/` – celá appka; presne tento priečinok sa nasadzuje na GitHub Pages
  - `logic.js` herná logika bez DOM, `app.js` UI, `storage.js` ukladanie (localStorage / Firestore)
  - `data/game.json` ryby, šance, oblasti, návnady · `data/market.json` ceny
  - `firebase-config.js` – konfigurácia prihlásenia cez Google (kým je `null`, login je vypnutý)
- `server.mjs` – lokálny server (statické súbory + živý market + lokálny seed fishdexu)
- `tools/update-data.mjs` – ťahá dáta z FISHAO Wiki
- `firestore.rules` – pravidlá databázy: každý hráč vidí len svoj dokument
- `.github/workflows/pages.yml` – nasadenie na Pages + obnova cien každých 6 hodín
- `data/profiles.json` – lokálny fishdex, je v `.gitignore`

Herný čas je UTC. Šance a ceny sú z FISHAO Wiki; profit je orientačný odhad (šanca × dnešná cena − návnada).

## Prihlásenie cez Google (Firebase)

1. [console.firebase.google.com](https://console.firebase.google.com) → nový projekt (Analytics netreba).
2. Build → Authentication → Sign-in method → zapni **Google**.
3. Build → Firestore Database → Create (production mode) → do Rules vlož obsah `firestore.rules`.
4. Project settings → Your apps → Web app → skopíruj `firebaseConfig` do `public/firebase-config.js`.
5. Po nasadení: Authentication → Settings → Authorized domains → pridaj `<github-meno>.github.io`.
