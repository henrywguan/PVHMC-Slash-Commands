# Extension logo design

Designed with the integrated [logo-design](../../.cursor/skills/logo-design/) skill ([kaankiziltug/logo-design-skill](https://github.com/kaankiziltug/logo-design-skill)), using brand assets sampled from [pvhmc.org](https://www.pvhmc.org/).

| Path | Contents |
|---|---|
| `BRIEF.md` | Discovery brief and assumptions |
| `CONCEPTS.md` | Checkpoint: three directions + recommendation |
| `brand-source/` | Favicon, header crop, color notes from the website |
| `concepts/` | SVG masters (black + color) |
| `renders/` | PNG previews and concept sheet |
| `kit/chrome/` | Shipped Chrome icon set + SVG masters |

## Skill usage

```bash
# Optional: attach the full 1,400+ SVG reference library
git clone --depth 1 https://github.com/kaankiziltug/logo-design-skill.git /tmp/logo-design-skill
ln -sfn /tmp/logo-design-skill/skills/logo-design/assets/library/svg \
  .cursor/skills/logo-design/assets/library/svg

python3 .cursor/skills/logo-design/scripts/svg_audit.py design/logo/concepts/concept-a-slash-p.svg
python3 .cursor/skills/logo-design/scripts/render_png.py design/logo/concepts/concept-a-slash-p-color.svg \
  --out-dir design/logo/renders --size 512
```
