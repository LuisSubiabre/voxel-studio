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

- Lienzo de hasta 256×256×256 con capas (mostrar/ocultar, bloquear, renombrar, duplicar, fusionar, reordenar y eliminar con la papelera de cada fila).
- Herramientas: lápiz, borrar, pintar, relleno, cuentagotas, caja (base + altura) y línea.
- Simetría en X, Y y Z.
- Deshacer/rehacer ilimitado (200 pasos), también para capas y cambios de paleta.
- Paleta indexada de hasta 255 colores: doble clic en un color para editarlo, y cambian todos los vóxeles que lo usan.
- Oclusión ambiental siempre activa; el modo render añade sombras y tone mapping.
- Colores que emiten luz, con halo (bloom) y luz real sobre lo que tienen cerca.
- Formato de proyecto `.vxs` (JSON comprimido con gzip).
- Exportación: OBJ (colores por vértice), glTF binario (.glb), PNG de la vista (opción de fondo transparente) y hoja de sprites isométricos (1, 4 u 8 direcciones).

## Seleccionar, mover y rotar

- **Seleccionar** (S): arrastra un **rectángulo** en pantalla y se seleccionan los vóxeles de la capa activa que quedan dentro, también los de atrás. Un **clic** en un vóxel lo selecciona solo a él. **Shift** añade y **Ctrl** quita.
- **Varita mágica** (W): un clic selecciona todos los vóxeles **conectados del mismo color**. Shift añade y Ctrl quita.
- **Ctrl+A** selecciona toda la capa activa. Los vóxeles seleccionados se tiñen de amarillo.
- **Gizmo 3D**: arrastra las **flechas** (X rojo, Y verde, Z azul) para mover por un eje, y arrastra un **aro** para rotar de 90° en 90°. Las **flechas del teclado** mueven de a 1 vóxel y **RePág/AvPág** en vertical.
- La barra amarilla tiene **rotar** y **voltear** en X, Y o Z, **duplicar** (Ctrl+D), **borrar** (Supr) y **Listo** (Esc).
- Mientras la mueves, la selección flota sobre los demás vóxeles sin borrarlos. Se fija con Enter o Listo, o al cambiar de herramienta, y queda como un solo paso de deshacer. Si pulsas deshacer mientras la mueves, vuelve a su sitio.

## Luz y materiales luminosos

- Elige un color y sube su **Brillo** (debajo de la paleta): ese color pasa a emitir luz. Los colores con brillo llevan un puntito blanco en la paleta.
- Pulsa **Ver luz** (o R, modo render) para verlo: los vóxeles brillantes resplandecen e iluminan con su color lo que tienen alrededor. La app agrupa los vóxeles brillantes cercanos y pone hasta 8 luces.
- En **Ambiente**: **Entorno** baja la luz del cielo y del sol (ponlo bajo para escenas nocturnas o de neón), **Halo** controla el resplandor y **Fondo** puede ser **Negro**, **Blanco** u **Otro** (cualquier color).
- **Luces** (hasta 5 por escena, en modo render):
  - **Añadir**: tecla **T** o el **+** de Luces en Ambiente. La luz aparece sobre el modelo, apuntando a su centro y ya seleccionada con su gizmo; si el modo render estaba apagado, se activa.
  - **Elegir**: clic en su marcador o en la lista. Un clic fuera la deselecciona.
  - **Mover**: arrastra las flechas del gizmo, o usa las flechas del teclado y RePág/AvPág.
  - **Girar** (Foco, Área y Sol): arrastra los aros del gizmo; también con Inclinar y Girar en el panel.
  - **Eliminar**: Supr o la papelera de la lista.
  - **Tipos**: **Punto** (en todas direcciones), **Foco** (cono, con **Ángulo**), **Área** (panel de luz suave, con **Tamaño**; no hace sombras) y **Sol** (luz paralela sobre toda la escena). Foco, Área y Sol apuntan según **Inclinar** y **Girar**; una línea discontinua muestra hacia dónde.
  - Todas tienen **Potencia** y **Color**; Punto y Foco también **Alcance** (en vóxeles). **Sombras** viene activado (salvo en Área); las sombras de luces de punto son las más costosas.
  - Los marcadores no aparecen en el PNG ni en los sprites exportados.
- El brillo, el ambiente y las luces se guardan en el proyecto y se pueden deshacer. El PNG exportado incluye el halo; OBJ y glb exportan solo los colores.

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
| Herramientas | S, W, B, E, P, F, I, U, L |
| Añadir luz | T |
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
