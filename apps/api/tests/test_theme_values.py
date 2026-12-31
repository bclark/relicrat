"""Theme parsing, accessibility and the only permitted CSS output."""
from copy import deepcopy
import pytest
from pydantic import ValidationError
from relicrat.theme_values import DEFAULT_THEME, FACTORY_COLORS, PRESETS, STORED_DEFAULT, Theme, contrast, theme_styles


def test_presets_and_contrast():
    assert contrast('#ffffff', '#000000') == 21
    assert contrast('#123456', '#123456') == 1
    for value in PRESETS:
        theme = Theme.model_validate(value)
        styles = theme_styles(theme)
        assert styles['--page'] == value['colors']['page']
        assert styles['colorScheme'] == value['mode']
        assert all(key.startswith('--') or key == 'colorScheme' for key in styles)


@pytest.mark.parametrize('patch', [
    {'schema_version': True}, {'schema_version': 2}, {'schema_version': '1'},
    {'name': ' '}, {'name': 'x'*61}, {'name': 'bad\x00name'},
    {'font': 'url(https://example.test/font)'}, {'spacing': '-100px'},
    {'density': 'tiny'}, {'corners': 4}, {'css': 'body { display:none }'},
])
def test_rejects_unsupported_values(patch):
    with pytest.raises(ValidationError):
        Theme.model_validate({**DEFAULT_THEME, **patch})


@pytest.mark.parametrize('key,value', [
    ('page', 'url(https://example.test/photo)'), ('page', '#fff'),
    ('ink', '#ffffff'), ('muted', '#dddddd'), ('accent', '#eeeeee'),
    ('accent_text', '#214fbd'), ('rule', None), ('unexpected', '#ffffff'),
    ('frame', None), ('frame', ''), ('frame', '#29483'), ('frame', 'url(https://example.test/photo)'),
])
def test_rejects_unsafe_or_unreadable_palette(key, value):
    theme = deepcopy(DEFAULT_THEME); theme['colors'][key] = value
    with pytest.raises(ValidationError):
        Theme.model_validate(theme)


def test_missing_keys_and_preview_choice_bounds():
    for key in DEFAULT_THEME:
        theme = deepcopy(DEFAULT_THEME); del theme[key]
        with pytest.raises(ValidationError): Theme.model_validate(theme)
    theme = Theme.model_validate({**DEFAULT_THEME, 'corners': 'square', 'density': 'compact', 'spacing':'airy'})
    styles = theme_styles(theme)
    assert styles['--radius'] == '0px' and styles['--row-pad'] == '10px'
    assert styles['--space'] == '44px'


def without_frame(theme):
    return {**theme, 'colors': {key: value for key, value in theme['colors'].items() if key != 'frame'}}


OLD_BLUE = {**STORED_DEFAULT, 'colors': {'page': '#f1f4f8', 'paper': '#ffffff', 'ink': '#1b2a3d', 'muted': '#53647a',
                                         'rule': '#cdd6e2', 'accent': '#214fbd', 'accent_text': '#ffffff', 'soft': '#e9effc'}}


@pytest.mark.parametrize('theme,frame', [
    (STORED_DEFAULT, '#29483E'),
    ({**STORED_DEFAULT, 'name': 'Mine', 'heading_font': 'serif'}, '#29483E'),
    ({**STORED_DEFAULT, 'colors': {key: value.lower() for key, value in FACTORY_COLORS.items()}}, '#29483E'),
    ({**STORED_DEFAULT, 'colors': {**FACTORY_COLORS, 'accent': '#285137'}}, '#2C3E2F'),
    (without_frame(PRESETS[1]), PRESETS[1]['colors']['frame']),
    (without_frame(PRESETS[2]), PRESETS[2]['colors']['frame']),
    (OLD_BLUE, '#1E3C7D'),
])
def test_a_theme_without_a_frame_gets_one_from_its_own_colors(theme, frame):
    before = deepcopy(theme)
    read = Theme.model_validate(theme)
    assert read.colors.frame == frame and theme == before
    # An export of what was read is complete and imports unchanged.
    assert Theme.model_validate(read.model_dump()).model_dump() == read.model_dump()
    assert Theme.model_validate_json(read.model_dump_json()).colors.frame == frame


def test_a_chosen_frame_is_kept():
    theme = deepcopy(DEFAULT_THEME); theme['colors']['frame'] = '#102030'
    assert Theme.model_validate(theme).model_dump() == theme


def test_text_on_any_frame_is_readable():
    levels = ('00', '33', '55', '70', '77', '80', '99', 'BB', 'FF')
    for preset in PRESETS:
        for frame in ('#' + r + g + b for r in levels for g in levels for b in levels):
            styles = theme_styles(Theme.model_validate({**preset, 'colors': {**preset['colors'], 'frame': frame}}))
            assert styles['--frame'] == frame
            assert contrast(styles['--frame-text'], frame) >= 4.5
    assert theme_styles(Theme.model_validate(DEFAULT_THEME))['--frame-text'] == '#F7F3E9'
    assert theme_styles(Theme.model_validate(PRESETS[2]))['--frame-text'] == '#F7F3E9'


def test_schema_offers_an_optional_frame_and_no_text_role():
    palette = Theme.model_json_schema()['$defs']['Palette']
    assert set(palette['properties']) == {*FACTORY_COLORS, 'frame'}
    assert set(palette['required']) == set(FACTORY_COLORS)
    assert 'default' not in palette['properties']['frame'] and palette['properties']['frame']['pattern']


@pytest.mark.parametrize('choice,archivo', [('sans', True), ('serif', False), ('mono', False)])
def test_only_sans_headings_use_archivo(choice, archivo):
    styles = theme_styles(Theme.model_validate({**DEFAULT_THEME, 'heading_font': choice}))
    assert ('--font-archivo' in styles['--heading-font']) is archivo
    assert 'archivo' not in styles['--font']
