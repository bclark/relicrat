"""Portable appearance values; never executable CSS, URLs, or inventory data."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Palette(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    page: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    paper: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    ink: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    muted: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    rule: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    accent: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    accent_text: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    soft: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    # Optional on the way in, always present afterwards: themes made before this color have none.
    frame: str = Field(default='', pattern=r'^#[0-9a-fA-F]{6}$', json_schema_extra=lambda schema: schema.pop('default', None))

    @model_validator(mode='after')
    def fill_frame(self):
        if 'frame' not in self.model_fields_set:
            self.frame = derived_frame(self)
        return self


def luminance(color: str) -> float:
    channels = [int(color[i:i+2], 16) / 255 for i in (1, 3, 5)]
    linear = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in channels]
    return sum(c * weight for c, weight in zip(linear, (.2126, .7152, .0722)))


def contrast(a: str, b: str) -> float:
    light, dark = sorted((luminance(a), luminance(b)), reverse=True)
    return (light + .05) / (dark + .05)


# The factory palette without its frame. Themes stored before the frame color still match it.
FACTORY_COLORS = {'page': '#F7F3E9', 'paper': '#FFFFFF', 'ink': '#302B28',
                  'muted': '#595650', 'rule': '#C6C9C3', 'accent': '#823B3D',
                  'accent_text': '#FFFFFF', 'soft': '#E8EEE9'}
FOREST = '#29483E'


def derived_frame(colors) -> str:
    """The frame of a theme that names none. This rule is fixed and documented in ADR 0007.

    The factory palette gets forest. A light theme gets the midpoint of its accent and
    text colors, which are both dark. A dark theme gets its page color at 70% brightness.
    """
    if all(getattr(colors, key).upper() == value for key, value in FACTORY_COLORS.items()):
        return FOREST
    def channels(color): return [int(color[i:i+2], 16) for i in (1, 3, 5)]
    if luminance(colors.ink) > luminance(colors.page):
        mixed = [c * 7 // 10 for c in channels(colors.page)]
    else:
        mixed = [(a + b) // 2 for a, b in zip(channels(colors.accent), channels(colors.ink))]
    return '#' + ''.join(f'{c:02X}' for c in mixed)


def frame_text(colors) -> str:
    """Text on the frame: the theme's own page or text color, or black or white if neither is readable.

    Black or white always reaches at least 4.5:1, so no frame color can be unreadable.
    """
    def best(*options): return max(options, key=lambda color: contrast(color, colors.frame))
    own = best(colors.page, colors.ink)
    return own if contrast(own, colors.frame) >= 4.5 else best('#FFFFFF', '#000000')


class Theme(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    schema_version: Literal[1]
    name: str = Field(min_length=1, max_length=60, pattern=r'^[^\x00-\x1f\x7f]+$')
    mode: Literal['light', 'dark']
    colors: Palette
    font: Literal['sans', 'serif', 'mono']
    heading_font: Literal['sans', 'serif', 'mono']
    spacing: Literal['close', 'balanced', 'airy']
    corners: Literal['square', 'soft', 'round']
    density: Literal['compact', 'comfortable']

    @field_validator('schema_version', mode='before')
    @classmethod
    def integer_version(cls, value):
        if type(value) is not int:
            raise ValueError('Schema version must be the integer 1')
        return value

    @model_validator(mode='after')
    def readable(self):
        for foreground in ('ink', 'muted', 'accent'):
            for background in ('page', 'paper', 'soft'):
                ratio = contrast(getattr(self.colors, foreground), getattr(self.colors, background))
                if ratio < 4.5:
                    raise ValueError(f'{foreground} on {background} needs contrast of at least 4.5:1 (currently {ratio:.2f}:1)')
        if contrast(self.colors.accent_text, self.colors.accent) < 4.5:
            raise ValueError('Button text on accent needs contrast of at least 4.5:1')
        if not self.name.strip():
            raise ValueError('Give the theme a name')
        return self


DEFAULT_THEME = {
    'schema_version': 1, 'name': 'RelicRat', 'mode': 'light',
    'colors': {**FACTORY_COLORS, 'frame': FOREST},
    'font': 'sans', 'heading_font': 'sans', 'spacing': 'balanced',
    'corners': 'soft', 'density': 'comfortable',
}
PRESETS = [DEFAULT_THEME, {
    **DEFAULT_THEME, 'name': 'Archive', 'heading_font': 'serif',
    'colors': {'page': '#f4efe4', 'paper': '#fffcf5', 'ink': '#292d24',
               'muted': '#555b4d', 'rule': '#c9c9b9', 'accent': '#285137',
               'accent_text': '#ffffff', 'soft': '#e8eddf', 'frame': '#283F2D'},
}, {
    **DEFAULT_THEME, 'name': 'After hours', 'mode': 'dark',
    'colors': {'page': '#18251F', 'paper': '#203028', 'ink': '#F7F3E9',
               'muted': '#C2C9C1', 'rule': '#586A5E', 'accent': '#E9C590',
               'accent_text': '#18251F', 'soft': '#2B3C31', 'frame': '#101915'},
}]
# What migration 0010 stores for a new installation. Its frame is filled in when it is read.
STORED_DEFAULT = {**DEFAULT_THEME, 'colors': FACTORY_COLORS}

FONTS = {'sans': 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
         'serif': 'Georgia, "Times New Roman", serif',
         'mono': 'ui-monospace, SFMono-Regular, Consolas, monospace'}
# The web app serves Archivo under this variable. A client without it falls back to the system font.
HEADING_FONTS = {**FONTS, 'sans': 'var(--font-archivo, system-ui), ' + FONTS['sans']}


def theme_styles(theme: Theme) -> dict[str, str]:
    styles = {'--' + key.replace('_', '-'): value for key, value in theme.colors.model_dump().items()}
    styles.update({'--frame-text': frame_text(theme.colors), '--hover': theme.colors.accent, '--focus': theme.colors.accent,
                   '--success': theme.colors.ink, '--font': FONTS[theme.font],
                   '--heading-font': HEADING_FONTS[theme.heading_font],
                   '--space': {'close': '20px', 'balanced': '32px', 'airy': '44px'}[theme.spacing],
                   '--radius': {'square': '0px', 'soft': '6px', 'round': '14px'}[theme.corners],
                   '--panel-radius': {'square': '0px', 'soft': '12px', 'round': '20px'}[theme.corners],
                   '--row-pad': '10px' if theme.density == 'compact' else '18px',
                   '--control-pad': '7px' if theme.density == 'compact' else '10px',
                   'colorScheme': theme.mode})
    return styles


# Keep migration 0024's frozen copy consistent. IS TRUE rejects missing/null fields.
THEME_CHECK = "(" + " AND ".join([
    "jsonb_typeof(theme) = 'object'", "octet_length(theme::text) <= 4096",
    "theme - ARRAY['schema_version','name','mode','colors','font','heading_font','spacing','corners','density']::text[] = '{}'::jsonb",
    "theme->'schema_version' = '1'::jsonb",
    "jsonb_typeof(theme->'name') = 'string' AND char_length(btrim(theme->>'name')) BETWEEN 1 AND 60 AND (theme->>'name') !~ '[[:cntrl:]]'",
    "theme->>'mode' IN ('light','dark')",
    "theme->>'font' IN ('sans','serif','mono')",
    "theme->>'heading_font' IN ('sans','serif','mono')",
    "theme->>'spacing' IN ('close','balanced','airy')",
    "theme->>'corners' IN ('square','soft','round')",
    "theme->>'density' IN ('compact','comfortable')",
    "jsonb_typeof(theme->'colors') = 'object'",
    "(theme->'colors') - ARRAY['page','paper','ink','muted','rule','accent','accent_text','soft','frame']::text[] = '{}'::jsonb",
    *[f"jsonb_typeof(theme->'colors'->'{key}') = 'string' AND (theme->'colors'->>'{key}') ~ '^#[0-9a-fA-F]{{6}}$'" for key in FACTORY_COLORS],
    # Only a missing frame is allowed; a JSON null is not SQL NULL and is refused.
    "(theme->'colors'->'frame' IS NULL OR (jsonb_typeof(theme->'colors'->'frame') = 'string' AND (theme->'colors'->>'frame') ~ '^#[0-9a-fA-F]{6}$'))",
]) + ") IS TRUE"
