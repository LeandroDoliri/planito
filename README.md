# Planito

Editor simple de planos de casas y departamentos, vistos desde arriba. Dibujás las paredes con su medida exacta, ponés puertas y ventanas, y probás cómo entran tus muebles con su tamaño real.

Funciona entero en el navegador: no hay cuentas ni servidor. El plano se guarda solo en ese navegador y se puede exportar a un archivo.

## Verlo en tu computadora

Hace falta [Node.js](https://nodejs.org) 22.12 o más nuevo.

```
npm install
npm run dev
```

Después abrí <http://localhost:5173>.

## Cómo se usa

- **Paredes**: hacé clic para empezar, apuntá con el mouse (o con las flechas del teclado), escribí la medida y apretá Enter. `350` son centímetros; también valen `350 cm`, `3,5 m` y `3.5 m`. Escape termina el trazo.
- **Qué mide el largo**: la cara interior de la pared, sin contar el grosor. Una habitación de 3,5 × 4 m tiene esos 3,5 × 4 m libres; el grosor se suma hacia afuera.
- **Divisorias y ambientes vecinos**: empezá sobre una pared existente. Podés escribir la distancia exacta a la esquina antes de marcar el comienzo.
- **Ambientes**: se detectan solos al cerrarse una vuelta, con su superficie libre. Tocá uno para cambiarle el nombre.
- **Puertas y ventanas**: elegí la herramienta y hacé clic sobre una pared. En el panel se ajustan el ancho, la distancia a cada extremo y el sentido de apertura.
- **Muebles**: tocá uno de la lista y arrastralo. Se pega a las paredes, muestra el espacio libre alrededor y se pone rojo si pisa una pared.

| Tecla | Acción |
| --- | --- |
| S, P, U, V | Seleccionar, Pared, Puerta, Ventana |
| Rueda, arrastrar el fondo | Acercar o alejar, desplazarse |
| Ctrl + Z, Ctrl + Y | Deshacer, rehacer |
| R, Ctrl + D, Supr | Girar, duplicar, borrar |
| Flechas (con Shift) | Mover el mueble 1 cm (10 cm) |

Si vas a borrar los datos del navegador o cambiar de computadora, exportá el plano antes.
