export const MINIMUM_PASSWORD_CHARACTERS = 12;
export const MAXIMUM_PASSWORD_BYTES = 72;
const MINIMUM_DISTINCT_CHARACTERS = 5;

export const PASSWORD_HINT = 'Cel puțin 12 caractere. O propoziție scurtă, ușor de ținut minte, este o alegere bună.';
/** The server also refuses passwords built from the name, the email or common words. */
export const PASSWORD_REJECTED = 'Parola este prea ușor de ghicit. Nu folosi numele, emailul sau cuvinte comune precum „parola”.';

export function getPasswordPolicyError(password) {
  if ([...password].length < MINIMUM_PASSWORD_CHARACTERS) {
    return `Parola trebuie să conțină cel puțin ${MINIMUM_PASSWORD_CHARACTERS} caractere.`;
  }

  if (new TextEncoder().encode(password).length > MAXIMUM_PASSWORD_BYTES) {
    return `Parola nu poate depăși ${MAXIMUM_PASSWORD_BYTES} de octeți.`;
  }

  if (new Set(password.toLowerCase()).size < MINIMUM_DISTINCT_CHARACTERS) {
    return `Folosește cel puțin ${MINIMUM_DISTINCT_CHARACTERS} caractere diferite.`;
  }

  return '';
}
