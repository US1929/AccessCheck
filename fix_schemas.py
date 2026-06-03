import re

path = "backend/app/schemas.py"
with open(path, "r") as f:
    content = f.read()

content = content.replace("gulpease: float", "readability_score: float")
content = content.replace("avg_gulpease: float", "avg_readability: float\n    readability_type: str = \"Gulpease\"")
content = content.replace("gulpease_score: float", "readability_score: float\n    lang: str = \"it\"")
content = content.replace("gulpease_before: float", "readability_score_before: float")
content = content.replace("gulpease_after: float", "readability_score_after: float")

# Add lang: str to RemediationRequest
content = content.replace("target_role: Literal[\"developer\", \"designer\"] = \"developer\"\n    node_data: dict | None = None", "target_role: Literal[\"developer\", \"designer\"] = \"developer\"\n    node_data: dict | None = None\n    lang: str = \"it\"")

with open(path, "w") as f:
    f.write(content)
