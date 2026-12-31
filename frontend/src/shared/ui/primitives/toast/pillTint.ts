/** Цвета категорий рассчитаны на светлый фон — на тёмной плашке их надо высветлить. */
export const pillTint = (color: string) => `color-mix(in srgb, ${color} 68%, white)`;
