# Bridž za Hano — kako napišem karto

Stran: https://maestroxiv.github.io/hana/

Ena karta = ena datoteka v `hana/posts/`, ime `LLLL-MM-DD-kratek-naslov.md`.
Datoteke, ki se začnejo z `_`, se ne prikažejo (npr. `_predloga.md`).

## Glava
```
---
title: Naslov
suit: spades      # spades=izvajalski problemi, hearts=obramba, diamonds=licitacija, clubs=atake
date: 2026-12-09
---
```
(`suit` sprejme tudi pik/srce/karo/križ ali S/H/D/C.)

## Zgradba karte (dve strani)
1. stran — teorija: vse od glave do vrstice `+++`
2. stran — problem: od `+++` do `???`
3. rešitev (skrita): pod `???`

## Oznake
- `!S !H !D !C` → ♠ ♥ ♦ ♣ (pravilne barve)
- `+++` v svoji vrstici → konec teorije, začetek problema
- `???` v svoji vrstici → vse pod njo je skrita rešitev
- Roke (PBN, vrstni red ♠.♥.♦.♣, T = 10, `-` = renons); izpusti roke, ki jih ne pokažeš:
  ````
  ```deal
  N: AK5.Q43.J982.765
  W: QT98..AKQ.J9876
  ```
  ````
- Licitacija (prva črka = delilec, `P` pas, `X`, `XX`, `?` za vprašanje, `AP` vsi pas, `1NT`/`1BA`):
  ````
  ```auction
  N: 1C P 1H P ?
  ```
  ````

Hitro z telefona: GitHub → Add file → Create new file v `hana/posts/`.
