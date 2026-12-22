# Co opravit a doplnit v editoru map (první region)

Výsledek zkušebního zapečení `layers/` z 22. 12. 2026. Kontrola (`verify.js`) prošla hlavně proto, že mapa je zatím skoro prázdná.
Souřadnice jsou `x, z`, odečtené z podkladové mapy (± několik jednotek).

Doporučené pořadí: začít body 1, 3, 5 a 8, protože na terénu a řekách závisí cesty i sídla. Potom v editoru použít „Bake region“
a zkontrolovat výsledek přímo v mapě.

## Opravit

- [ ] 1. **Bystrá** začíná i končí uprostřed mapy, má jen úsek (965, 692) → (1048, 720). Prodloužit na západ přes (947, 685) a (757, 702) až k okraji a na východ přes (1144, 772), (1280, 827) a (1476, 877) k okraji.
- [ ] 2. **Žernoseky** (937, 654) nemají žádnou cestu.

## Vrstvy, které úplně chybí

- [ ] 3. **Výšky a členitost** (`elevation.png`, `relief.png`): celá země je rovina ve výšce 3.
- [ ] 4. **Les, povrch a volné plochy** (`forest.png`, `ground.png`, `clear.png`): bez nich nerostou lesy a všude je louka.

## Řeky a hory

- [ ] 5. **Šumná**: (985, 510) → (913, 607) → do Bystré u (947, 685).
- [ ] 6. **Šerá**: (700, 572) → do Bystré u (757, 702).
- [ ] 7. **Potoky** kolem Jívohradu a Nového Údolí.
- [ ] 8. **Suché skály** jako hřeben, zhruba (990, 722) → (1120, 967), a k nim bariéra až k jižnímu břehu Bystré.
- [ ] 9. **Vrchol Přilba**, asi (1182, 557).

## Sídla

- [ ] 10. **Město Dvojhradí** (1476, 872). Tečka leží přímo na řece, město patří na jižní břeh.
- [ ] 11. **Velké vesnice**:
  - [ ] Brod nad Šumnou (959, 671)
  - [ ] Loučná (784, 761)
  - [ ] Jívohrad (1245, 659)
  - [ ] Štíty (965, 830)
- [ ] 12. **Vesnice na západě**:
  - [ ] Olšina (760, 553)
  - [ ] Karhany (985, 520)
  - [ ] Ostromeč (923, 606)
  - [ ] Hliniště (921, 742)
  - [ ] Sekeřice (774, 890)
  - [ ] Vrbice (1083, 652)
  - [ ] Šestipsy (1122, 588)
  - [ ] Pařezov (1109, 737)
- [ ] 13. **Vesnice na východě**:
  - [ ] Sedlo (1193, 824)
  - [ ] Osek (1302, 553)
  - [ ] Nové Údolí (1310, 863)
  - [ ] Hluboká (1337, 769)
  - [ ] Hůrka (1447, 934)
  - [ ] Mrcholovy (1485, 588)
  - [ ] Bukovany (1522, 743)
  - [ ] Černava (1546, 674)
- [ ] 14. **Skalní město**, asi (1290, 715).

## Cesty, přechody a pravidla

- [ ] 15. **Hlavní cesty**: Dvojhradí – Brod nad Šumnou – Loučná a Dvojhradí – Hluboká – Osek.
- [ ] 16. **Přechody**: most severně od Loučné (784, 700), brod přes Šumnou u Brodu (940, 672), most u Dvojhradí (1476, 877).
- [ ] 17. **Kontroly průchodnosti**: Loučná a Dvojhradí musí být spojené. Vrchovina a Ketensko mají být oddělené, kromě mostu u Loučné, brodu přes Šumnou a pozdější cesty po břehu jezera.
- [ ] 18. **Zóny zvěře** a **popisky** (Ketensko, Osnotská vrchovina, Suché skály, řeky).
