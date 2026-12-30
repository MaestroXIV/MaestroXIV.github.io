# Prihod

Evidenca delovnega časa: Prihod / Odhod, odmori, odsotnosti z odobritvami, pregled za vodje in kadrovsko, izvoz za plače. Slovensko in angleško, na telefonu in računalniku.

Dokler je `config.js` prazen, stran teče kot **predstavitev** z izmišljenimi ljudmi. Kasneje je predstavitev vedno na `?demo`.

## Kako je sestavljeno

- `core.js`: vsa pravila (ure, odmori, dopust, prazniki, odobritve, pravice). Ista datoteka teče v Google Apps Script, v predstavitvi in v testih.
- `app.js`, `app.css`, `i18n.js`: zasloni in besedila. `sw.js`: opomniki na telefonu.
- `backend/`: Google Apps Script. Podatke hrani v Google preglednici, preverja prijavo, pošilja e-pošto in obvestila. V tem repozitoriju ni nobenih osebnih podatkov ali gesel.

## Priklop na Google Drive (približno 10 minut)

1. Odpri <https://script.google.com>, klikni **New project** in ga poimenuj Prihod.
2. V datoteko `Code.gs` prilepi celotno vsebino [`backend/Prihod.gs`](backend/Prihod.gs).
3. **Project Settings** > vklopi **Show "appsscript.json"**. V urejevalniku odpri `appsscript.json` in vanj prilepi [`backend/appsscript.json`](backend/appsscript.json).
4. Izberi funkcijo `setup` in klikni **Run**. Google vpraša za dovoljenja. Pri zasebnem računu pokaže opozorilo, da aplikacija ni preverjena: **Advanced** > **Go to Prihod**. Nastane preglednica *Prihod - evidenca delovnega časa*, ti pa si prva oseba z dostopom kadrovske.
5. **Deploy** > **New deployment** > **Web app**, Execute as **Me**, Who has access **Anyone**. Kopiraj naslov, ki se konča z `/exec`.
   "Anyone" pomeni le, da telefon doseže prijavo. Brez kode ali Google prijave ne dobi ničesar.
6. Naslov vpiši v `config.js`.
7. **Project Settings** > **Script Properties**: dodaj `APP_URL` z naslovom te strani (za povezave v e-pošti).

Prijava deluje s šestmestno kodo po e-pošti. Za gumb **Prijava z Googlom** v Google Cloud ustvari OAuth Client ID (Web application, Authorized JavaScript origin je domena te strani) in ga dodaj kot Script Property `GOOGLE_CLIENT_ID`.

Po spremembi kode: `sh backend/build.sh`, prilepi `Prihod.gs`, nato **Deploy** > **Manage deployments** > uredi > **New version**. Naslov ostane isti.

## Pravila

- Odmor je plačan. Do 30 + 15 minut se ne odšteje nič, od 46. minute naprej se odšteje presežek in dan se označi.
- Samodejno 8:00 do 16:00 vklopi kadrovska za vsakega posebej. Po 17:00 se vpiše samo na delovni dan brez zapisa in brez odsotnosti. Zapis je označen kot samodejen.
- Dopust, delo od doma, službena pot in neplačan dopust: vodja, nato kadrovska. Bolniška in izredna odsotnost veljata takoj.
- Stari dopust velja do 30. junija. Neporabljeni dnevi se prenesejo v novo leto.
- Popravki zahtevajo razlog in ostanejo v dnevniku sprememb. Odstranjeni zapisi ostanejo v preglednici s statusom `void`.

Preglednico naj vidi samo kadrovska. Kdor jo lahko ureja, lahko podatke spremeni mimo dnevnika.

## Plače

**Kadrovska > Plače**: za vsakega zaposlenega bruto plača, delovna doba, razdalja ali vozovnica, malica, otroci; za posamezen mesec nagrada, odobrene nadure, druga povračila in odtegljaj. Aplikacija iz zapisov ur izračuna, koliko prejme zaposleni in koliko plača podjetje.

**Fiksni dogovor**: dogovorjeni mesečni znesek minus strošek plače za podjetje in minus drugi stroški podjetja zanj je znesek za doplačilo. Izplačila se vpišejo ločeno z datumom in opombo, na primer številko računa. *Še dolgujemo* je seštevek vseh doplačil in začetnega dolga minus vsa izplačila. Dogovor ne vpliva na izračun plače, davkov ali prispevkov.

Informativni izračun za prototip. Uporablja prispevke 23,1 % in 17,1 %, OZP 39,36 €, dohodninsko lestvico za leto izplačila (2026 in 2027), malico do 7,96 € in prevoz do 0,21 €/km oziroma 140 € na mesec brez davka. Viri: [racunovodja.com](https://www.racunovodja.com/clanki.asp?clanek=14073%2FLestvica_za_odmero_dohodnine_in_olajsave_za_leto_2026_-_dohodninska_lestvica), [moj-racun.si, lestvica](https://moj-racun.si/dohodninska-lestvica), [moj-racun.si, prispevki](https://moj-racun.si/blog/obracun-plac-2026), [ZZZS, OZP](https://www.vasco.si/wp-content/uploads/datoteke/OZP-informacije-za-delodajalce_ZZZS.pdf), [nalog.si, prevoz](https://nalog.si/vodic/prevoz-na-delo-2026).

Ni zajeto: regres, poslovna uspešnost brez dohodnine, bonitete, bolniška v breme ZZZS, olajšava za mlade. Odstotki dodatkov so v **Pravila** in jih je treba uskladiti s kolektivno pogodbo.

## Izvoz za kadrovsko

**Kadrovska > Izvoz**: izberi obdobje (do enega leta) in enega ali vse zaposlene.

- **Excel** z listi Obračun, Plače, Fiksni dogovor, Izplačila po dogovoru, Dnevna evidenca, Odsotnosti, Popravki. Ure so decimalna števila (7,5), datumi pravi datumi.
- **Tisk ali PDF**: ena stran na zaposlenega in mesec, s prostorom za podpis.
- **CSV** obračuna za uvoz v plačilni program (podpičja, decimalna vejica).

Vsak izvoz se zapiše v dnevnik sprememb. Zaposleni lahko svoj mesec prenese ali natisne sam.

## Testi

`node --test prihod/test/*.test.js`

Ob vsaki spremembi strani povečaj `?v=` v `index.html` in številko v `sw.js`, da telefoni takoj dobijo novo različico.
