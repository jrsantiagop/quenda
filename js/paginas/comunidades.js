// ============================================================================
// QUENDA — Panel de comunidades (solo superadministrador)
// Crear/editar comunidades y entrar a administrar una de ellas.
// ============================================================================

import { listComunidades, saveComunidad, listViviendas, listUsuarios, listEstructura, exportarTodo } from '../db.js?v=20261213c';
import { elegirComunidad } from '../estado.js?v=20261213c';
import { esc, toast, abrirModal } from '../ui.js?v=20261213c';
import { descargarArchivo, fechaCorta } from '../exportar.js?v=20261213c';

export async function render(cont, ctx) {
  const [comunidades, usuarios] = await Promise.all([listComunidades(), listUsuarios()]);

  const stats = {};
  await Promise.all(comunidades.map(async (c) => {
    const [viviendas, estructura] = await Promise.all([listViviendas(c.id), listEstructura(c.id)]);
    stats[c.id] = {
      viviendas: viviendas.filter((v) => v.activo !== false).length,
      cuentas: usuarios.filter((u) => u.comunidadId === c.id && u.activo !== false).length,
      unidades: estructura.length,
    };
  }));

  const tipoTexto = (t) => (t === 'torres' ? 'Torres / Edificios' : 'Calles con casas');

  cont.innerHTML = `
    <div class="cabecera-pagina">
      <div>
        <h1 class="titulo-pagina">Comunidades</h1>
        <p class="subtitulo">Todas las urbanizaciones registradas en QUENDA.</p>
      </div>
      <div class="cabecera-acciones">
        <button class="boton" id="btn-respaldo-total" title="Descarga TODAS las comunidades en un solo archivo JSON">🗄️ Respaldo total</button>
        <button class="boton boton-primario" id="btn-nueva-com">+ Nueva comunidad</button>
      </div>
    </div>
    <div class="lista-tarjetas" id="tarjetas-comunidades"></div>`;

  const tarjetas = cont.querySelector('#tarjetas-comunidades');
  if (!comunidades.length) {
    tarjetas.innerHTML = '<div class="vacio">Aún no hay comunidades. Crea la primera con el botón «Nueva comunidad».</div>';
  }

  comunidades.forEach((c) => {
    const s = stats[c.id] || { viviendas: 0, cuentas: 0, unidades: 0 };
    const articulo = document.createElement('article');
    articulo.className = 'tarjeta-comunidad';
    articulo.innerHTML = `
      ${c.imagenUrl ? `<img class="tc-imagen" src="${esc(c.imagenUrl)}" alt="Imagen del residencial" style="object-fit:${c.imagenFit === 'contain' ? 'contain' : 'cover'};background:#fff">` : ''}
      <header class="tc-cab">
        <div>
          <h2 class="tc-nombre">${esc(c.nombre)}</h2>
          <span class="tc-tipo">${tipoTexto(c.tipoEstructura)}</span>
        </div>
        <span class="badge ${c.activa ? 'badge-ok' : 'badge-gris'}">${c.activa ? 'Activa' : 'Inactiva'}</span>
      </header>
      <div class="tc-stats">
        <span class="stat"><strong>${s.unidades}</strong>${c.tipoEstructura === 'torres' ? ' torres' : ' calles'}</span>
        <span class="stat"><strong>${s.viviendas}</strong> viviendas</span>
        <span class="stat"><strong>${s.cuentas}</strong> cuentas</span>
      </div>
      <div class="tc-acciones">
        <button class="boton boton-primario" data-accion="administrar">Administrar</button>
        <button class="boton" data-accion="editar">Editar</button>
      </div>`;

    articulo.querySelector('[data-accion="administrar"]').addEventListener('click', () => administrar(c));
    articulo.querySelector('[data-accion="editar"]').addEventListener('click', () => formulario(c, cont, ctx));
    tarjetas.appendChild(articulo);
  });

  cont.querySelector('#btn-nueva-com').addEventListener('click', () => formulario(null, cont, ctx));

  cont.querySelector('#btn-respaldo-total').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const respaldo = await exportarTodo();
      descargarArchivo(
        `respaldo-total-quenda-${fechaCorta()}.json`,
        JSON.stringify(respaldo, null, 2),
        'application/json;charset=utf-8',
      );
      toast(`Respaldo total descargado (${respaldo.comunidades.length} comunidades)`, 'ok');
    } catch (err) {
      toast('No se pudo generar el respaldo: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

/** Pone la comunidad como activa y navega al directorio (o a estructura si está vacía). */
async function administrar(comunidad) {
  const estructura = await listEstructura(comunidad.id);
  await elegirComunidad(comunidad);
  if (!estructura.length) {
    toast('Configura primero las calles o torres.', 'info');
    location.hash = '#/estructura';
  } else {
    location.hash = '#/directorio';
  }
}

/** Comprime una foto a JPEG (máx. ~1400 px por lado) para guardarla en la
 *  comunidad sin acercarse al límite de tamaño de un documento de Firestore. */
async function comprimirImagen(archivo) {
  if (!archivo.type.startsWith('image/')) throw new Error('El archivo no es una imagen.');
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      im.src = url;
    });
    const intentos = [
      { max: 1400, calidad: 0.82 },
      { max: 1200, calidad: 0.7 },
      { max: 960, calidad: 0.55 },
    ];
    for (const t of intentos) {
      const escala = Math.min(1, t.max / img.naturalWidth, t.max / img.naturalHeight);
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.max(1, Math.round(img.naturalWidth * escala));
      lienzo.height = Math.max(1, Math.round(img.naturalHeight * escala));
      lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
      const dataUrl = lienzo.toDataURL('image/jpeg', t.calidad);
      if (dataUrl.length <= 900000) return dataUrl;
    }
    throw new Error('La imagen es demasiado grande incluso comprimida. Prueba una foto más liviana.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function formulario(comunidad = null, cont, ctx) {
  const c = comunidad || {};
  const contenido = document.createElement('div');
  contenido.className = 'form-grid';
  contenido.innerHTML = `
    <div class="campo campo-ancho">
      <label>Nombre de la comunidad</label>
      <input id="f-com-nombre" value="${esc(c.nombre || '')}" placeholder="Ej: Residencial Los Álamos" required>
    </div>
    <div class="campo">
      <label>Organización</label>
      <select id="f-com-tipo">
        <option value="calles" ${c.tipoEstructura !== 'torres' ? 'selected' : ''}>Calles con casas</option>
        <option value="torres" ${c.tipoEstructura === 'torres' ? 'selected' : ''}>Torres / Edificios</option>
      </select>
    </div>
    <div class="campo">
      <label>Color principal</label>
      <input type="color" id="f-com-primario" value="${esc(c.colorPrimario || '#b34a2b')}">
    </div>
    <div class="campo">
      <label>Color de acento</label>
      <input type="color" id="f-com-acento" value="${esc(c.colorAcento || '#e08a2e')}">
    </div>
    <div class="campo campo-ancho">
      <label>📷 Imagen del residencial (foto, opcional)</label>
      <input type="file" id="f-com-imagen-archivo" accept="image/*">
      <small class="texto-suave">Elige una foto del residencial desde tu computadora o celular (se ajusta automáticamente). Se muestra como portada en el menú lateral y en el directorio.</small>
      <img id="f-com-imagen-previa" class="com-imagen-previa ${c.imagenUrl ? '' : 'oculto'}" ${c.imagenUrl ? `src="${esc(c.imagenUrl)}"` : ''} alt="Imagen del residencial">
      <button type="button" class="boton boton-mini boton-peligro" id="f-com-imagen-quitar" style="margin-top:8px" ${c.imagenUrl ? '' : 'hidden'}>Quitar imagen</button>
    </div>
    <div class="campo campo-ancho">
      <label>Presentación de la imagen en el encabezado</label>
      <select id="f-com-imagen-fit">
        <option value="cover" ${c.imagenFit !== 'contain' ? 'selected' : ''}>Portada (recorta los bordes, ideal para fotos)</option>
        <option value="contain" ${c.imagenFit === 'contain' ? 'selected' : ''}>Completa (sin recortar, ideal para logos)</option>
      </select>
      <small class="texto-suave">Si tu imagen es el logo del residencial, elige «Completa» para que no se corte en el directorio.</small>
    </div>
    <div class="campo campo-ancho">
      <label>Logo del residencial (URL de imagen, opcional)</label>
      <input id="f-com-logo" value="${esc(c.logoUrl || '')}" placeholder="https://mi-sitio.cl/logo.png">
      <small class="texto-suave">Solo para el logo pequeño: pega un enlace https a la imagen. La foto del residencial se sube con el campo de arriba.</small>
    </div>
    <div class="campo campo-ancho">
      <label class="label-check">
        <input type="checkbox" id="f-com-activa" ${c.activa !== false ? 'checked' : ''}>
        Comunidad activa (los administradores pueden entrar)
      </label>
    </div>`;

  const { pie, cerrar } = abrirModal({ titulo: comunidad ? 'Editar comunidad' : 'Nueva comunidad', contenido });

  // Imagen del residencial: subir (con compresión), ver previa y quitar.
  let imagenActual = c.imagenUrl || '';
  const inputImagen = contenido.querySelector('#f-com-imagen-archivo');
  const previaImagen = contenido.querySelector('#f-com-imagen-previa');
  const btnQuitarImagen = contenido.querySelector('#f-com-imagen-quitar');
  function pintarPrevia() {
    if (imagenActual) previaImagen.src = imagenActual;
    else previaImagen.removeAttribute('src');
    previaImagen.classList.toggle('oculto', !imagenActual);
    btnQuitarImagen.hidden = !imagenActual;
  }
  inputImagen.addEventListener('change', async () => {
    const archivo = inputImagen.files[0];
    if (!archivo) return;
    try {
      imagenActual = await comprimirImagen(archivo);
      pintarPrevia();
      toast('Imagen lista. Pulsa «Guardar» para aplicarla.');
    } catch (err) {
      toast(err.message || 'No se pudo cargar la imagen.', 'error');
    }
  });
  btnQuitarImagen.addEventListener('click', () => {
    imagenActual = '';
    inputImagen.value = '';
    pintarPrevia();
  });

  const btnCancelar = document.createElement('button');
  btnCancelar.className = 'boton';
  btnCancelar.type = 'button';
  btnCancelar.textContent = 'Cancelar';
  btnCancelar.addEventListener('click', cerrar);

  const btnGuardar = document.createElement('button');
  btnGuardar.className = 'boton boton-primario';
  btnGuardar.type = 'button';
  btnGuardar.textContent = 'Guardar';
  btnGuardar.addEventListener('click', async () => {
    const nombre = contenido.querySelector('#f-com-nombre').value.trim();
    if (!nombre) { toast('Ingresa el nombre de la comunidad.', 'error'); return; }
    const datos = {
      nombre,
      tipoEstructura: contenido.querySelector('#f-com-tipo').value,
      colorPrimario: contenido.querySelector('#f-com-primario').value,
      colorAcento: contenido.querySelector('#f-com-acento').value,
      logoUrl: contenido.querySelector('#f-com-logo').value.trim(),
      imagenUrl: imagenActual,
      imagenFit: contenido.querySelector('#f-com-imagen-fit').value,
      activa: contenido.querySelector('#f-com-activa').checked,
    };
    btnGuardar.disabled = true;
    btnGuardar.textContent = 'Guardando…';
    try {
      await saveComunidad(datos, c.id || null);
      cerrar();
      toast('Comunidad guardada.');
      render(cont, ctx);
    } catch (err) {
      toast(err.message || 'No se pudo guardar.', 'error');
      btnGuardar.disabled = false;
      btnGuardar.textContent = 'Guardar';
    }
  });

  pie.append(btnCancelar, btnGuardar);
}
