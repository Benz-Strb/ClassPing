import { createTranslate } from "../../../mobile/src/lib/translate";
import { MESSAGES } from "./messages";

export { asLang, LANGUAGES, type Lang } from "../../../mobile/src/lib/translate";

export const LANG_COOKIE = "classping-lang";
export const translate = createTranslate(MESSAGES);
