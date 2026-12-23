# Fishao Helper

Osobná wiki + fishdex + profit radca pre [FISHAO](https://www.fishao.net). Čisto statická appka bez závislostí.

```sh
npm start              # lokálne: http://localhost:4747 (živé ceny z marketu)
npm run update-data    # znovu stiahne herné dáta, ceny, Herba aj návody z wiki do public/data/
npm test
```

- `public/` – celá appka; presne tento priečinok sa nasadzuje na GitHub Pages
  - `logic.js` herná logika bez DOM, `app.js` UI, `storage.js` ukladanie (localStorage / Firestore)
  - `data/game.json` ryby, šance, oblasti, návnady · `data/market.json` ceny + dnešný Herb · `data/guides.json` návody
  - `i18n.js` + `lang/cz.js`, `lang/en.js` – jazyk stránky (SK/CZ/EN): texty v kóde sú po slovensky v ``tt`…` ``,
    čeština a angličtina sú slovníky (kľúč = slovenský text); herné výrazy sa držia textov FISHAO Wiki
  - `data/names.<jazyk>.json` – SK/CZ názvy rýb, oblastí, návnad a prútov z wiki (generuje `update-data`)
  - `data/guides.json` – návody z wiki po anglicky; `guides.sk.json` / `guides.cz.json` sú ručné preklady, ktoré platia,
    kým sa originál nezmení (`update-data` vypíše, ktorý preklad treba obnoviť)
  - `firebase-config.js` – konfigurácia prihlásenia cez Google (kým je `null`, login je vypnutý)
- `server.mjs` – lokálny server (statické súbory + živý market + lokálny seed fishdexu)
- `tools/update-data.mjs` – ťahá dáta z FISHAO Wiki (`--market-only` len ceny a Herba, `--guides-only` len návody)
- `tools/daily-market.sh` – raz za herný deň stiahne ceny a pushne ich; môže bežať na viacerých počítačoch.
  Na Windowse ho do Plánovača úloh pridá `powershell -ExecutionPolicy Bypass -File tools\install-windows-task.ps1`
  (treba Git for Windows a Node.js v PATH), log je v `data/market.log`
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
