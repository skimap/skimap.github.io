import {format, type StringKey} from '../i18n'

/** A run's name as a title: a bare number ("2", "8b") reads as a run, a real name stays as it is. */
export function runTitle(name: string, t: (k: StringKey) => string): string {
    if (/^\d+$/.test(name)) return format(t('seg.runNo'), {n: name});
    if (/^\d{1,3}[a-z]$/i.test(name)) return format(t('seg.runCode'), {n: name});
    return name;
}
