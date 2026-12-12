# Hasičská revue

Webová aplikace pro podporu hasičských soutěží a jejich vyhodnocování. Projekt propojuje mobilní rozhraní pro účastníky a organizátory s QR kódy, hodnocením stanovišť a vědomostním kvízem.

## Vývojová verze 1.1.0-beta.26

[Veřejná ukázka](https://hasicska-revue-beta.lyricalearth.chatgpt.site) simuluje průběh soutěže v jednom prohlížeči. Používejte pouze zkušební údaje. V roli pořadatele otevřete Ročník, zkontrolujte rozlosování a zprávy a spusťte soutěž. Poté přepínejte mezi jednotkou, hodnotitelem, pozorovatelem a vedením. Údaje z ukázky se nepřenášejí mezi telefony.

Vývojová aplikace je v adresáři `ostry-provoz/`. Pro zkoušku se sdílenými daty vyžaduje samostatnou testovací tabulku, testovací nasazení `Code.gs` a jeho adresu v `TEST_API_URL` v souboru `config.js`. Připojení k produkčnímu nasazení je ve vývojovém nastavení blokované. Kořenový `index.html` je původní prototyp. Soubor `AUDIT.md` popisuje stav při verzi 1.1.0-alpha.1.

Automatické testy se spouštějí z kořene repozitáře příkazem `node --test tests/*.test.*`. Testy používají simulaci služeb Google. Před nasazením do terénu zbývá ověřit souběžnou práci na telefonech se samostatnou testovací tabulkou a skutečné doručování oznámení.

## Funkce

- Samostatné obrazovky podle role, například pozorovatel a hodnotitel.
- QR kódy pro rychlé otevření příslušného stanoviště nebo přehledu.
- Evidence hodnocení stanovišť, poznámek a zjištěných nedostatků.
- Vědomostní kvíz a přehled chyb, kritických chyb a doporučení.
- Souhrnná zpráva dostupná po načtení QR kódu, včetně barevného rozlišení stavu.
- Rozhraní navržené pro použití na mobilních telefonech během soutěže.
- Napojení na Google Apps Script a Google Sheets pro práci s výsledky a jejich uchovávání.

## Cíl projektu

Zjednodušit průběh soutěže, zpřístupnit informace účastníkům i hodnotitelům a vytvořit přehlednější podklady pro vyhodnocení bez nutnosti ručně skládat všechny informace.

## Vývoj

Aplikace se vyvíjí postupně podle praktických zkušeností z provozu. Při nasazení je důležité testovat oprávnění, dostupnost dat a správné fungování QR odkazů.

