import { useLang, useT } from '../lib/preferences';
import { LANGUAGES } from '../lib/translate';
import { changeLook } from './LookChange';
import { Segmented } from './Segmented';

export function LanguagePicker() {
  const t = useT();
  return <Segmented role="radio" label={t('ภาษา')} items={LANGUAGES.map(item => ({ key: item.code, label: item.name }))} value={useLang()} onChange={lang => changeLook({ lang })} />;
}
