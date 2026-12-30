import { activo } from './entorno.js';
import { limpiarVencidas } from './almacen.js';
// En claude.ai lee la IA y no cambia nada; esto es para cuando la página se abre en otro lado.
if (activo) {
  import('./revision.js');
  const limpiar = () => limpiarVencidas().catch((e) => console.error('Fotos vencidas', e));
  limpiar(); setInterval(limpiar, 36e5);
}
