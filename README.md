# Voxel Studio

Editor de voxel art minimalista y multiplataforma (Windows, macOS, Linux) hecho con Electron + Three.js.

## Uso

```
npm install
npm start
```

## Crear instaladores

```
npm run dist:win     # instalador NSIS + portable (.exe)
npm run dist:mac     # .dmg (hay que compilarlo en un Mac)
npm run dist:linux   # AppImage + .deb
```

Los instaladores quedan en `dist/`.

## Funciones

- Lienzo de hasta 256×256×256 con capas (mostrar/ocultar, bloquear, renombrar, duplicar, fusionar, reordenar).
- Herramientas: lápiz, borrar, pintar, relleno, cuentagotas, caja (base + altura) y línea.
- Simetría en X, Y y Z.
- Deshacer/rehacer ilimitado (200 pasos), también para capas y cambios de paleta.
- Paleta indexada de hasta 255 colores: doble clic en un color para editarlo, y cambian todos los vóxeles que lo usan.
- Oclusión ambiental siempre activa; el modo render añade sombras y tone mapping.
- Formato de proyecto `.vxs` (JSON comprimido con gzip).
- Exportación: OBJ (colores por vértice), glTF binario (.glb), PNG de la vista (opción de fondo transparente) y hoja de sprites isométricos (1, 4 u 8 direcciones).

## Seleccionar, mover y rotar

- **Seleccionar** (S): arrastra un **rectángulo** en pantalla y se seleccionan los vóxeles de la capa activa que quedan dentro, también los de atrás. Un **clic** en un vóxel lo selecciona solo a él. **Shift** añade y **Ctrl** quita.
- **Varita mágica** (W): un clic selecciona todos los vóxeles **conectados del mismo color**. Shift añade y Ctrl quita.
- **Ctrl+A** selecciona toda la capa activa. Los vóxeles seleccionados se tiñen de amarillo.
- **Gizmo 3D**: arrastra las **flechas** (X rojo, Y verde, Z azul) para mover por un eje, y arrastra un **aro** para rotar de 90° en 90°. Las **flechas del teclado** mueven de a 1 vóxel y **RePág/AvPág** en vertical.
- La barra amarilla tiene **rotar** y **voltear** en X, Y o Z, **duplicar** (Ctrl+D), **borrar** (Supr) y **Listo** (Esc).
- Mientras la mueves, la selección flota sobre los demás vóxeles sin borrarlos. Se fija con Enter o Listo, o al cambiar de herramienta, y queda como un solo paso de deshacer. Si pulsas deshacer mientras la mueves, vuelve a su sitio.

## Modo fácil

El botón **Fácil** de la barra superior (o Ver → Modo fácil) activa ayudas para principiantes. La app recuerda la elección.

- **Plantillas** para empezar: casa, árbol, personaje, coche, seta o lienzo en blanco, con miniaturas.
- **Lienzo de 16³** y simetría en X activada, para que todo quede equilibrado.
- **Pincel de 1, 2 o 3 bloques** (teclas 1, 2, 3) para el lápiz, el borrador y la pintura.
- Botones grandes de **Deshacer / Rehacer** siempre visibles.

## Controles

| Acción | Control |
|---|---|
| Dibujar | Clic izquierdo |
| Orbitar | Clic derecho |
| Desplazar | Botón central o Shift + clic derecho |
| Zoom | Rueda |
| Borrar con lápiz, caja o línea | Shift |
| Cuentagotas rápido | Alt |
| Herramientas | B, E, P, F, I, U, L |
| Simetría | X, Y, Z |
| Cuadrícula / Render / Centrar | G / R / C |
| Color anterior / siguiente | [ / ] |
| Atajos | F1 |

El menú está en el botón ☰ de arriba a la izquierda.

## Estructura

- `main.js`: proceso principal (ventana, menú, diálogos de archivo).
- `preload.js`: puente seguro entre la ventana y el sistema de archivos.
- `src/js/model.js`: datos de vóxeles en chunks de 16³, capas e historial.
- `src/js/mesher.js`: genera la malla con caras ocultas eliminadas y oclusión ambiental.
- `src/js/view.js`: escena Three.js, cámara, luces, previsualizaciones y capturas.
- `src/js/tools.js`: raycast por vóxeles (DDA) y herramientas.
- `src/js/io.js`: guardar/abrir y exportaciones.
- `src/js/app.js`: interfaz y atajos.
