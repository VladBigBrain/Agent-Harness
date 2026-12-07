# Qwen4 Local в BB

BB запускает OpenCode в режиме ACP с аргументами `--pure acp`. OpenCode обращается к llama-server на `127.0.0.1:18081/v1`. Конфигурация рассчитана на Qwen4 35B A3B в формате GGUF, файл проектора для изображений и окно контекста 65 536 токенов.

- [opencode.json](opencode.json) задаёт адрес, идентификатор модели, модальности и лимиты.
- [agent.template.json](agent.template.json) содержит запись для **Settings → ACP providers → Custom agents**. Замените `__PROFILE_DIR__` абсолютным путём к папке с `opencode.json`. Укажите путь к установленному `opencode`, если BB запускается с другим PATH. Добавьте запись к уже настроенным агентам.
- [models.ini.template](models.ini.template) содержит параметры llama-server и имена двух файлов GGUF. Для восстановления замените `__MODEL_DIR__` абсолютным путём к каталогу модели и сохраните результат как `bb-provider/models.ini` внутри этого каталога.
- [local.bb.qwen4-35b.plist.template](local.bb.qwen4-35b.plist.template) содержит конфигурацию пользовательской службы macOS. Она ожидает двоичный файл `llama-b12973/llama-server` и папку `bb-provider` внутри `__MODEL_DIR__`. Перед регистрацией службы подставьте реальные пути. Бинарник, веса и кэш устанавливаются отдельно.
