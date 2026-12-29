#!/bin/sh
# Makes throwaway certificates for local HTTPS tests: sh certificates.sh EMPTY_DIRECTORY_OUTSIDE_THE_REPOSITORY
set -eu
[ "$#" -eq 1 ] || { echo 'Usage: sh certificates.sh DIRECTORY' >&2; exit 2; }
mkdir -p "$1/res/raw" "$1/res/xml"
cd "$1"
export MSYS_NO_PATHCONV=1
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -keyout ca-key.pem -out res/raw/test_ca.pem \
  -subj '/CN=Synthetic test authority' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign'
openssl req -newkey rsa:2048 -nodes -keyout server-key.pem -out server.csr -subj '/CN=localhost'
printf 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n' > server.ext
openssl x509 -req -in server.csr -CA res/raw/test_ca.pem -CAkey ca-key.pem -CAserial ca.srl -CAcreateserial -days 7 -extfile server.ext -out server.pem
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -keyout untrusted-key.pem -out untrusted.pem \
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost'
cat > res/xml/network_security_config.xml <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
            <certificates src="@raw/test_ca" />
        </trust-anchors>
    </base-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
</network-security-config>
XML
