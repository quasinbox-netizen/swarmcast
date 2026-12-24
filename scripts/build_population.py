"""Builds lib/nl-population.js from the open data of Statistics Netherlands (CBS) + the 2025 election result (Kiesraad).
Run: python scripts/build_population.py     (needs internet, no key)"""
import json, pathlib, urllib.parse, urllib.request

BASE = "https://opendata.cbs.nl/ODataApi/odata/"
OUT = pathlib.Path(__file__).resolve().parent.parent / "lib" / "nl-population.js"
SEX = {"3000": "m", "4000": "f"}
AGES = {"18-24": ["53050"], "25-34": ["53500"], "35-44": ["53700"], "45-54": ["53800"], "55-64": ["53900"], "65-74": ["53925"], "75+": ["53994"]}
EDU = {"2018700": "low", "2018740": "mid", "2018790": "high"}
PERIOD_Q = "2026KW03"


def get(table, flt, select=None):
    q = {"$format": "json", "$filter": flt}
    if select:
        q["$select"] = select
    url = f"{BASE}{table}/TypedDataSet?" + urllib.parse.urlencode(q, quote_via=urllib.parse.quote)
    rows = json.load(urllib.request.urlopen(url, timeout=90))["value"]
    assert rows, f"no rows: {table} {flt}"
    return [{k: v.strip() if isinstance(v, str) else v for k, v in r.items()} for r in rows]


def share(d):
    t = sum(d.values())
    return {k: round(v / t, 4) for k, v in d.items()}


# minors 15-17 per sex, to turn "15 to 25" into 18-24. Nearly all of them have at most lower-secondary education, so they come off "low".
minors = {s: 0 for s in SEX.values()}
for r in get("7461bev", "Perioden eq '2026JJ00' and BurgerlijkeStaat eq 'T001019' and (Leeftijd eq '11500' or Leeftijd eq '11600' or Leeftijd eq '11700')"):
    if r["Geslacht"] in SEX:
        minors[SEX[r["Geslacht"]]] += r["Bevolking_1"] / 1000

# joint cells sex x age x education (thousands)
joint = {}
for r in get("85313NED", f"Perioden eq '{PERIOD_Q}' and Onderwijsrichting eq 'T001072'"):
    for a, codes in AGES.items():
        if r["Leeftijd"] in codes and r["Geslacht"] in SEX and r["Onderwijsniveau"] in EDU:
            joint[f"{SEX[r['Geslacht']]}|{a}|{EDU[r['Onderwijsniveau']]}"] = r["Bevolking_1"]
for s, n in minors.items():
    joint[f"{s}|18-24|low"] = max(0, joint[f"{s}|18-24|low"] - n)
assert len(joint) == 42, len(joint)

# work position given sex x age x education (15-75; 75+ is treated as retired)
work = {}
W = {"permanent": "WerknemerMetVasteArbeidsrelatie_5", "flexible": "WerknemerMetFlexibeleArbeidsrelatie_6", "self": "Zelfstandige_7", "unemployed": "WerklozeBeroepsbevolking_20", "inactive": "NietBeroepsbevolking_22"}
for r in get("85266NED", f"Perioden eq '{PERIOD_Q}'"):
    for a, codes in AGES.items():
        if r["Leeftijd"] in codes and r["Geslacht"] in SEX and r["HoogstBehaaldOnderwijsniveau"] in EDU:
            work[f"{SEX[r['Geslacht']]}|{a}|{EDU[r['HoogstBehaaldOnderwijsniveau']]}"] = share({k: r[c] or 0 for k, c in W.items()})

# household position given sex x age (18-24 uses 20-25: living at home is overstated by 15-19)
FIVE = {"70500": "18-24", "70600": "25-34", "70700": "25-34", "70800": "35-44", "70900": "35-44", "71000": "45-54", "71100": "45-54", "71200": "55-64", "71300": "55-64",
        "71400": "65-74", "71500": "65-74", "71600": "75+", "71700": "75+", "71800": "75+", "71900": "75+", "22000": "75+"}
hh = {}
for r in get("71488ned", "RegioS eq 'NL01  ' and Perioden eq '2025JJ00'"):
    if r["Leeftijd"] in FIVE and r["Geslacht"] in SEX:
        d = hh.setdefault(f"{SEX[r['Geslacht']]}|{FIVE[r['Leeftijd']]}", dict.fromkeys(["parental_home", "single", "couple", "couple_kids", "single_parent"], 0))
        d["parental_home"] += r["ThuiswonendKind_3"]
        d["single"] += r["Alleenstaand_4"]
        d["couple"] += r["PartnerInNietGehuwdPaarZonderKi_6"] + r["PartnerInGehuwdPaarZonderKinderen_7"]
        d["couple_kids"] += r["PartnerInNietGehuwdPaarMetKinderen_8"] + r["PartnerInGehuwdPaarMetKinderen_9"]
        d["single_parent"] += r["OuderInEenouderhuishouden_10"]
hh = {k: share(v) for k, v in hh.items()}

# tenure given age of the household (dwellings)
TA = {"41421": ["18-24", "25-34"], "53710": ["35-44", "45-54"], "53910": ["55-64", "65-74"], "21600": ["75+"]}
TT = {"A028868": "owner", "A047038": "social_rent", "A047039": "private_rent"}
ten = {}
for r in get("86065NED", "RegioS eq 'NL01  ' and Woningtype eq 'T001100' and Perioden eq '2024JJ00'"):
    if r["Huishoudenskenmerken"] in TA and r["EigendomWoning"] in TT:
        for a in TA[r["Huishoudenskenmerken"]]:
            ten.setdefault(a, {})[TT[r["EigendomWoning"]]] = r["WoningenInVoorraad_1"]
ten = {k: share(v) for k, v in ten.items()}

u = get("70072ned", "RegioS eq 'NL01  ' and Perioden eq '2026JJ00'")[0]
urban = share({"very_urban": u["ZeerSterkStedelijk_22"], "urban": u["SterkStedelijk_23"], "moderate": u["MatigStedelijk_24"], "low": u["WeinigStedelijk_25"], "rural": u["NietStedelijk_26"]})

# Tweede Kamer election of 29 October 2025: votes per list, eligible voters (Kiesraad)
votes = {"D66": 1790634, "PVV": 1760966, "VVD": 1505829, "GroenLinks-PvdA": 1352163, "CDA": 1246874, "JA21": 628517, "FvD": 480393, "BBB": 279916, "DENK": 250368, "SGP": 238093, "PvdD": 219371, "ChristenUnie": 201361, "SP": 199585, "50PLUS": 151053, "Volt": 116468}
votes["other"] = 10571990 - sum(votes.values())
votes["none"] = 13589128 - 10571990
vote = share(votes)

data = {
    "country": "NL", "built": "2026-12-23",
    "sources": ["CBS 85313NED (education x age x sex, 2026 Q3)", "CBS 7461bev (minors, 1 Jan 2026)", "CBS 85266NED (work, 2026 Q3)", "CBS 71488ned (households, 1 Jan 2025)", "CBS 86065NED (tenure, 31 Dec 2024)", "CBS 70072ned (urbanity, 2026)", "Kiesraad, Tweede Kamer election 29 Oct 2025"],
    "joint": {k: round(v / sum(joint.values()), 5) for k, v in sorted(joint.items())}, "work": work, "household": hh, "tenure": ten, "urban": urban, "vote": vote,
}
OUT.write_text("// Generated by scripts/build_population.py from CBS open data (CC BY 4.0) and the Kiesraad result. Do not edit by hand.\nexport default " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8")
print("written", OUT, "cells", len(joint), "work", len(work), "hh", len(hh), "tenure", len(ten), "adults(k)", round(sum(joint.values())))
