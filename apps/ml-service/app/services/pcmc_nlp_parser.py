"""
PCMC NLP Parser
Extracts structured fields from free-text municipal infrastructure requests.
Uses regex + keyword matching (primary) with optional spaCy enhancement.
"""
import re
from typing import Optional
from pydantic import BaseModel

class ParsedRequest(BaseModel):
    project_type: str  # road, metro, water_line, park, bridge, drainage
    location_description: str
    start_location: Optional[str] = None
    end_location: Optional[str] = None
    budget_crores: Optional[float] = None
    deadline_months: Optional[int] = None
    green_infra_requested: bool = True
    road_width_target_m: Optional[float] = None
    special_constraints: dict = {}
    confidence: float = 0.8

class PCMCNLPParser:
    """Parses PCMC officer requests using regex + keyword rules."""
    
    PROJECT_TYPE_KEYWORDS = {
        "road": ["road", "highway", "street", "lane", "widen", "widening", "carriageway", "footpath"],
        "metro": ["metro", "subway", "underground", "rail", "railway", "station", "transit"],
        "water_line": ["water", "pipeline", "sewage", "drainage pipe", "supply line", "water main"],
        "park": ["park", "garden", "playground", "green space", "recreation"],
        "bridge": ["bridge", "flyover", "overpass", "underpass", "culvert"],
        "drainage": ["drain", "drainage", "stormwater", "flood", "canal", "nullah"],
    }
    
    PCMC_LOCATIONS = [
        "nigdi", "akurdi", "pimpri", "chinchwad", "bhosari", "wakad", "hinjawadi",
        "pcmc", "pradhikaran", "sector", "chakan", "moshi", "alandi", "dehu road",
        "talegaon", "ravet", "punawale", "tathawade", "baner", "aundh", "kothrud",
        "kalewadi", "pimple saudagar", "pimple nilakh", "sangvi"
    ]
    
    def parse(self, text: str) -> ParsedRequest:
        text_lower = text.lower()
        
        # 1. Project type
        project_type = self._extract_project_type(text_lower)
        
        # 2. Location
        location_desc, start_loc, end_loc = self._extract_location(text_lower, text)
        
        # 3. Budget
        budget = self._extract_budget(text)
        
        # 4. Deadline
        deadline = self._extract_deadline(text_lower)
        
        # 5. Width (for roads)
        width = self._extract_width(text)
        
        # 6. Green infra
        green = self._extract_green_infra(text_lower)
        
        # 7. Special constraints
        constraints = self._extract_constraints(text_lower)
        
        return ParsedRequest(
            project_type=project_type,
            location_description=location_desc,
            start_location=start_loc,
            end_location=end_loc,
            budget_crores=budget,
            deadline_months=deadline,
            green_infra_requested=green,
            road_width_target_m=width,
            special_constraints=constraints,
        )
    
    def _extract_project_type(self, text: str) -> str:
        scores = {pt: 0 for pt in self.PROJECT_TYPE_KEYWORDS}
        for pt, keywords in self.PROJECT_TYPE_KEYWORDS.items():
            for kw in keywords:
                if kw in text:
                    scores[pt] += 1
        best = max(scores, key=scores.get)
        return best if scores[best] > 0 else "road"
    
    def _extract_location(self, text_lower: str, text_orig: str):
        found = [loc for loc in self.PCMC_LOCATIONS if loc in text_lower]
        if len(found) >= 2:
            return f"{found[0].title()} to {found[1].title()}", found[0].title(), found[1].title()
        elif len(found) == 1:
            return found[0].title(), found[0].title(), None
        
        # Fallback: look for "between X and Y" or "from X to Y"
        m = re.search(r'(?:between|from)\s+([A-Za-z\s]+?)\s+(?:and|to)\s+([A-Za-z\s]+?)(?:\s|$|,|\.)', text_orig, re.I)
        if m:
            return f"{m.group(1).strip()} to {m.group(2).strip()}", m.group(1).strip(), m.group(2).strip()
        
        return "PCMC Area", None, None
    
    def _extract_budget(self, text: str) -> Optional[float]:
        amount = r'(?<![\d,.])(\d+(?:,+\d+)*(?:\.\d+)?)(?!\d|[.,]+\d)'
        # Allow spaces around grouping commas only when a monetary unit follows,
        # so prose commas between separate constraints (e.g. "budget 50, 200 trees") stay split.
        spaced_amount = r'(?<![\d,.])(\d+(?:(?:\s*,)+\s*\d+)*(?:\.\d+)?)(?!\d|[.,]+\d)'
        currency = r'(?:rs\.?|₹|inr)'
        unit = r'(?P<unit>cr(?:ore)?s?|la(?:kh|c(?:h)?)s?|rupees?)\b'
        patterns = [
            rf'{currency}\s*{spaced_amount}\s*{unit}',
            rf'{spaced_amount}\s*{unit}',
            rf'budget\s+(?:of|is|=)?\s*{currency}?\s*{amount}',
        ]
        for pat in patterns:
            m = re.search(pat, text, re.I)
            if m:
                raw = re.sub(r'\s+', '', m.group(1))
                whole = raw.partition('.')[0]
                if ',' in whole and not re.fullmatch(
                    r'\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}', whole
                ):
                    return None
                value = float(raw.replace(',', ''))
                matched_unit = (m.groupdict().get('unit') or '').lower()
                if matched_unit.startswith('la'):
                    return value / 100
                if matched_unit.startswith('rupee'):
                    return value / 10_000_000
                return value
        return None
    
    def _extract_deadline(self, text: str) -> Optional[int]:
        m = re.search(r'(\d+)\s*(?:month|months)', text, re.I)
        if m:
            return int(m.group(1))
        m = re.search(r'(\d+)\s*(?:year|years)', text, re.I)
        if m:
            return int(m.group(1)) * 12
        return None
    
    def _extract_width(self, text: str) -> Optional[float]:
        # The word boundary after the unit keeps words such as months and
        # miles from matching as metres, while explicit width phrases win
        # over any other measurement mentioned earlier in the request.
        unit = r'(?:meters?|metres?|m)\b'
        patterns = [
            rf'(\d+(?:\.\d+)?)\s*{unit}\s*(?:wide|width)\b',
            rf'\bwidth\s*(?:of|to|=|:)?\s*(\d+(?:\.\d+)?)(?:\s*{unit})?',
            rf'(\d+(?:\.\d+)?)\s*{unit}',
        ]
        for pattern in patterns:
            m = re.search(pattern, text, re.I)
            if m:
                return float(m.group(1))
        return None
    
    def _extract_green_infra(self, text: str) -> bool:
        negative = ["no tree", "no green", "no plant", "without tree", "no vegetation"]
        for neg in negative:
            if neg in text:
                return False
        return True
    
    def _extract_constraints(self, text: str) -> dict:
        constraints = {}
        if any(w in text for w in ["heritage", "historic"]):
            constraints["heritage_zone"] = True
        if any(w in text for w in ["utility", "pipeline", "cable", "underground"]):
            constraints["underground_utilities"] = True
        if any(w in text for w in ["residential", "school", "hospital"]):
            constraints["sensitive_surroundings"] = True
        return constraints

# Singleton
_parser = None

def get_parser() -> PCMCNLPParser:
    global _parser
    if _parser is None:
        _parser = PCMCNLPParser()
    return _parser
