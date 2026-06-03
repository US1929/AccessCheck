import re

path = "backend/app/scanner.py"
with open(path, "r") as f:
    content = f.read()

flesch_code = """
def _flesch_reading_ease(text: str, words: list[str], sentences: int) -> float:
    # Syllable approximation: count vowels, subtract consecutive vowels and silent 'e' at the end
    syllables = 0
    for word in words:
        w = word.lower()
        if len(w) <= 3:
            syllables += 1
            continue
        vowels = "aeiouy"
        count = 0
        prev_vowel = False
        for char in w:
            if char in vowels:
                if not prev_vowel:
                    count += 1
                prev_vowel = True
            else:
                prev_vowel = False
        if w.endswith('e') and not w.endswith('le'):
            count -= 1
        syllables += max(1, count)
    
    if len(words) == 0:
        return 0.0
    
    score = 206.835 - 1.015 * (len(words) / max(1, sentences)) - 84.6 * (syllables / len(words))
    return round(max(0.0, min(100.0, score)), 1)
"""

content = content.replace("def _gulpease(text: str, words: list[str], sentences: int) -> float:", flesch_code + "\ndef _gulpease(text: str, words: list[str], sentences: int) -> float:")

# Replace _calculate_readability arguments
content = content.replace("def _calculate_readability(page, result: dict[str, Any]) -> None:", "def _calculate_readability(page, result: dict[str, Any], lang: str) -> None:")

# Inside _calculate_readability
replace_readability = """
    for idx, (selector, text) in enumerate(blocks.items()):
        clean = re.sub(r'\\s+', ' ', text).strip()
        words = [w for w in re.split(r'\\W+', clean) if len(w) > 1]
        sentences = max(1, len(re.findall(r'[.!?…]+', clean)))
        
        if lang.startswith('it'):
            score = _gulpease(clean, words, sentences)
            r_type = "Gulpease"
        else:
            score = _flesch_reading_ease(clean, words, sentences)
            r_type = "Flesch"
        
        readability_blocks.append(ReadabilityBlock(
            text_preview=clean[:80] + ("..." if len(clean) > 80 else ""),
            text_full=clean,
            word_count=len(words),
            readability_score=score,
            level=_level_from_gulpease(score),
            selector=selector
        ))
    
    if readability_blocks:
        avg_score = round(sum(b.readability_score for b in readability_blocks) / len(readability_blocks), 1)
        result["readability"] = ReadabilityResult(
            page_url=page.url,
            avg_readability=avg_score,
            readability_type=r_type,
            overall_level=_level_from_gulpease(avg_score),
            blocks=readability_blocks,
            vague_links=vague_links
        ).model_dump()
"""

# We need to replace the body of the loop and the if readability_blocks
content = re.sub(r"    for idx, \(selector, text\) in enumerate\(blocks\.items\(\)\):.*?result\[\"readability\"\] = ReadabilityResult\(.*?\)\.model_dump\(\)", replace_readability, content, flags=re.DOTALL)

# Modify call to _calculate_readability
content = content.replace("_calculate_readability(page, result)", "lang = await page.evaluate(\"document.documentElement.lang\") or 'en'\n        _calculate_readability(page, result, lang)")

with open(path, "w") as f:
    f.write(content)
