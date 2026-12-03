// Reglas de una contraseña nueva en el navegador, iguales a passwordRule del servidor: mínimo 8
// caracteres, con letras y números. Las usan el cambio de la propia contraseña y la recuperación.
export const NEW_PASSWORD_RULES = {
  required: 'La contraseña nueva es requerida.',
  minLength: { value: 8, message: 'Mínimo 8 caracteres.' },
  validate: (value) => (/[A-Za-z]/.test(value) && /\d/.test(value)) || 'Debe tener al menos una letra y un número.'
};

export const NEW_PASSWORD_HELP = 'Mínimo 8 caracteres, con letras y números.';
