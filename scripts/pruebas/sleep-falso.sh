#!/usr/bin/env bash
#
# Sustituto de «sleep» para las pruebas de scripts/tunel.sh: no espera.
#
# El script real aguarda hasta un minuto a que el túnel entregue su dirección.
# Con este sustituto, la prueba en la que la dirección nunca llega termina al instante.

exit 0
