#!/usr/bin/env bash
# Génère une autorité de certification locale + un certificat serveur pour les IP du PC.
# Usage : bash tools/spike-relay/make-certs.sh   (depuis la racine du projet)
# Résultat : certs/ca.crt (à installer sur l'iPhone), certs/server.crt, certs/server.key
set -euo pipefail
export MSYS_NO_PATHCONV=1  # Git Bash : ne pas transformer "/CN=..." en chemin Windows
cd "$(dirname "$0")/../.."
mkdir -p certs
cd certs

# IP IPv4 locales (hors 127.x) détectées via ipconfig
mapfile -t IPS < <(ipconfig | tr -d '\r' | grep -E "IPv4" | sed -E 's/.*: *([0-9.]+).*/\1/' | grep -v '^127\.' || true)
SAN="DNS:localhost,IP:127.0.0.1"
for ip in "${IPS[@]}"; do SAN="$SAN,IP:$ip"; done
echo "SAN = $SAN"

if [ ! -f ca.key ]; then
  openssl req -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes \
    -keyout ca.key -out ca.crt \
    -subj "/CN=Connector Local CA/O=Connector" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign"
fi

# iOS exige : SAN, EKU serverAuth, validité <= 825 jours, SHA-256, RSA >= 2048
openssl req -newkey rsa:2048 -sha256 -nodes -keyout server.key -out server.csr -subj "/CN=Connector PC"
cat > server.ext <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$SAN
EOF
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out server.crt -days 800 -sha256 -extfile server.ext
rm -f server.csr server.ext
echo "OK : certs/ca.crt, certs/server.crt, certs/server.key"
