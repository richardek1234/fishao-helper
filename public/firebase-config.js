// Konfigurácia Firebase projektu pre prihlásenie cez Google + ukladanie fishdexu do cloudu.
// Ak sa nastaví na `null`, appka funguje bez prihlásenia a fishdex drží len v prehliadači.
//
// Tieto hodnoty NIE sú tajné (sú v každej Firebase web appke); dáta chránia pravidlá
// vo firestore.rules a zoznam povolených domén v Authentication -> Settings.
export const firebaseConfig = {
  apiKey: 'AIzaSyB6uf9a6HX0fxXCPXRkPQLkAxyZP8OwkUU',
  authDomain: 'fishao-261c9.firebaseapp.com',
  projectId: 'fishao-261c9',
  storageBucket: 'fishao-261c9.firebasestorage.app',
  messagingSenderId: '626453117804',
  appId: '1:626453117804:web:73b6e91719a7f41ee25149',
};
