// Whether an area save is running; a service worker update must not reload the page then.
let saving = false;

export const setSaving = (value: boolean): void => { saving = value; };
export const isSaving = (): boolean => saving;
