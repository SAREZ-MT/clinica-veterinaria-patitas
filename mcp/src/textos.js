// Redacción de las respuestas. Cada elemento de una lista va en su propia línea, con «- ».

const VACUNAS = { multiple: "múltiple", triple_felina: "triple felina" };
const ESTADOS = { al_dia: "al día", vencida: "vencida", sin_registro: "sin registro" };
const DIAS_DE_LA_SEMANA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

const cantidad = (numero, uno, varios) => `${numero} ${numero === 1 ? uno : varios}`;

/** Nombre de la vacuna como se escribe: «múltiple» en vez de «multiple». */
const nombreDeVacuna = (vacuna) => VACUNAS[vacuna] ?? vacuna.replaceAll("_", " ");

/** El teléfono nunca se muestra completo: solo sus cuatro últimos dígitos. */
const telefono = (final) => (final ? `teléfono que termina en ${final}` : "sin teléfono registrado");

/** Fecha con su día de la semana: «lunes 2026-12-21». El día llega como número, 1 lunes a 7 domingo. */
export const fechaConDia = (fecha, diaDeLaSemana) =>
  `${DIAS_DE_LA_SEMANA[diaDeLaSemana - 1]} ${fecha}`;

export function fichaDeMascota(mascota) {
  const raza = mascota.raza ? ` (${mascota.raza})` : "";
  const citas = mascota.citas_programadas
    ? ` · citas programadas: ${mascota.citas_programadas}`
    : "";
  return (
    `- ${mascota.id_mascota} · ${mascota.nombre} · ${mascota.especie}${raza}` +
    ` · nació el ${mascota.fecha_nacimiento}` +
    ` · dueño: ${mascota.dueno} · ${telefono(mascota.telefono_final)}${citas}`
  );
}

export function resultadoDeBusqueda(mascotas, limite) {
  if (mascotas.length === 0) {
    return "No se encontró ninguna mascota con ese nombre ni un dueño con ese documento.";
  }
  const visibles = mascotas.slice(0, limite);
  const lineas = [`Mascotas encontradas (${visibles.length}):`, ...visibles.map(fichaDeMascota)];
  if (mascotas.length > limite) {
    lineas.push("Hay más coincidencias. Escriba un término más preciso para verlas.");
  }
  return lineas.join("\n");
}

export function horariosDelDia(fecha, diaDeLaSemana, horarios) {
  const dia = fechaConDia(fecha, diaDeLaSemana);
  if (horarios.length === 0) {
    return `No quedan horarios libres el ${dia}.`;
  }
  return [
    `Horarios libres el ${dia} (${horarios.length}):`,
    ...horarios.map((horario) => `- ${horario.hora} · ${cantidad(horario.cupos, "cupo", "cupos")}`),
  ].join("\n");
}

export function citaAgendada(mascota, cita, { fecha, hora, motivo }) {
  return (
    `Cita ${cita.id_cita} agendada para ${mascota.nombre} (${mascota.id_mascota})` +
    ` el ${fechaConDia(fecha, cita.dia_de_la_semana)} a las ${hora} con ${cita.veterinario}.` +
    ` Motivo: ${motivo}`
  );
}

export function citaCancelada(cita) {
  return (
    `Cita ${cita.id_cita} cancelada. Quedó libre el horario del` +
    ` ${fechaConDia(cita.fecha, cita.dia_de_la_semana)} a las ${cita.hora}.`
  );
}

export function historialDeVacunas(mascota, aplicadas, proximas) {
  return [
    `Vacunas de ${mascota.nombre} (${mascota.id_mascota}), ${mascota.especie}.`,
    "",
    aplicadas.length > 0 ? `Dosis aplicadas (${aplicadas.length}):` : "No tiene dosis registradas.",
    ...aplicadas.map(
      (dosis) => `- ${nombreDeVacuna(dosis.vacuna)} · dosis ${dosis.dosis} · ${dosis.fecha}`,
    ),
    "",
    "Próxima dosis de cada vacuna de su plan:",
    ...proximas.map(
      (proxima) =>
        `- ${nombreDeVacuna(proxima.vacuna)}` +
        ` · próxima dosis: ${proxima.proxima_dosis ?? "sin fecha"}` +
        ` · ${ESTADOS[proxima.estado] ?? proxima.estado}`,
    ),
  ].join("\n");
}

function lineaDeDosis(dosis, cuando) {
  return (
    `- ${cuando} · ${dosis.nombre} (${dosis.id_mascota}), ${dosis.especie}` +
    ` · ${nombreDeVacuna(dosis.vacuna)}` +
    ` · dueño: ${dosis.dueno} · ${telefono(dosis.telefono_final)}`
  );
}

export function dosisProximas(dosis, dias, hoy) {
  const plazo = dias === 1 ? "el próximo día" : `los próximos ${dias} días`;
  const pie = `Hoy es ${hoy} en la clínica.`;
  if (dosis.length === 0) {
    return `Ninguna mascota tiene una dosis en ${plazo}. ${pie}`;
  }
  return [
    `Dosis que tocan en ${plazo} (${dosis.length}). ${pie}`,
    ...dosis.map((una) => {
      const falta = una.dias === 0 ? "hoy" : `en ${cantidad(una.dias, "día", "días")}`;
      return lineaDeDosis(una, `${una.fecha} (${falta})`);
    }),
  ].join("\n");
}

export function dosisVencidas(dosis, mes, hoy) {
  const delMes = mes ? ` que tocaban en ${mes}` : "";
  const pie = `Hoy es ${hoy} en la clínica.`;
  if (dosis.length === 0) {
    return `No hay vacunas vencidas${delMes}. ${pie}`;
  }
  return [
    `Vacunas vencidas${delMes} (${dosis.length}). ${pie}`,
    ...dosis.map((una) =>
      lineaDeDosis(una, `tocaba el ${una.fecha} (hace ${cantidad(una.dias, "día", "días")})`),
    ),
  ].join("\n");
}
