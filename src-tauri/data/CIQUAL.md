# Table CIQUAL embarquée

`ciqual.tsv` est généré à partir de la table de composition nutritionnelle des aliments
Ciqual 2025 publiée par l’Anses (Observatoire des aliments).

- Source : <https://doi.org/10.57745/RDMHWY>
- Copie utilisée pour la génération : <https://zenodo.org/records/17550133> (version du
  3 novembre 2025)
- Licence : Licence Ouverte / Etalab 2.0 sur le dépôt Recherche Data Gouv, CC BY 4.0 sur
  la copie Zenodo. Attribution obligatoire.
- Citation : Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.

Le fichier contient une ligne par aliment (3 484 aliments) avec : code Ciqual, nom
français, groupe, énergie (kJ et kcal), eau, protéines, glucides, lipides, sucres,
fibres, sel, sodium, calcium, fer, magnésium, potassium, vitamine C, vitamine E et
vitamine D pour 100 g. La vitamine E est issue de l’alpha-tocophérol, avec repli sur le
champ « Vitamin E » lorsqu’il est renseigné dans la source.

Régénération :

```bash
python3 scripts/generate-ciqual.py
```

Les valeurs « &lt; x » sont enregistrées avec la borne `x`, les « traces » avec la
valeur 0, et les valeurs absentes restent vides (NULL en base). Le backend calcule un
nom de recherche normalisé à l’import.
