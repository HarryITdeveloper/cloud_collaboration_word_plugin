#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

VENV_DIR=".venv"

if [[ -d "$VENV_DIR" ]]; then
  echo "[info] 虚拟环境 $VENV_DIR 已存在，跳过创建。"
else
  echo "[info] 正在创建虚拟环境 $VENV_DIR ..."
  python3 -m venv "$VENV_DIR"
fi

source "$VENV_DIR/bin/activate"

echo "[info] 升级 pip ..."
python -m pip install --upgrade pip

echo "[info] 安装依赖 requirements.txt ..."
pip install -r requirements.txt

echo "[info] 环境准备就绪。接下来可执行:"
echo "  source $SCRIPT_DIR/$VENV_DIR/bin/activate"
echo "  python seed_user.py demo demo123   # 初始化测试账号"
echo "  python app.py                      # 启动后端"

