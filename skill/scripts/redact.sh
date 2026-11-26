#!/bin/sh
# 提交前敏感信息扫描。发现即非零退出。
# 用法: ./redact.sh <目录或文件...>
set -u
targets="$@"
[ $# -eq 0 ] && targets="."
status=0

scan() {
  pat="$1"; label="$2"; shift 2
  hits=$(grep -RInE "$pat" "$@" 2>/dev/null | grep -v 'REDACTED' | grep -v '<GATEWAY_KEY>' | grep -v 'sk-\*\*\*' | head -20)
  if [ -n "$hits" ]; then
    echo "[LEAK] $label"
    echo "$hits" | sed 's/^/  /'
    status=1
  fi
}

scan 'sk-[A-Za-z0-9_-]{16,}'                 'API key (sk-...)'          $targets
scan '(Bearer|authorization|x-api-key)[[:space:]]*[:=][[:space:]]*[A-Za-z0-9_-]{16,}' 'Authorization header' $targets
scan '/Users/[A-Za-z0-9._-]+/'               '本机用户绝对路径'            $targets
# 内网域名后缀。把你自己公司的加进来，用 | 分隔：CORP_TLDS='mycorp|internal'
CORP_TLDS="${CORP_TLDS:-internal|corp|intra|lan|local}"
scan "[a-z0-9.-]+\.($CORP_TLDS)\b"           '内网域名'                    $targets
scan '\b(10|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9]{1,3}\.[0-9]{1,3}' '内网 IP' $targets
scan '(client_secret|refresh_token|access_token)[[:space:]]*[=:][[:space:]]*[A-Za-z0-9._-]{12,}' 'OAuth secret/token' $targets
scan 'GOCSPX-[A-Za-z0-9_-]+'                 'Google OAuth secret'        $targets

if [ $status -eq 0 ]; then
  echo "[OK] 未发现明显敏感信息"
fi
exit $status
