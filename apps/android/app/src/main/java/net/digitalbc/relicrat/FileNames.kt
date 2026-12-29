package net.digitalbc.relicrat

/** Makes a name from a web page safe to suggest in the system save dialog. */
object FileNames {
    private const val MAX_LENGTH = 120

    fun safe(name: String?): String {
        val base = name.orEmpty().substringAfterLast('/').substringAfterLast('\\')
            .filterNot { it.isISOControl() || it.category == CharCategory.FORMAT || it.isSurrogate() || it in "<>:\"|?*" }
            .trim().trimStart('.').trimEnd('.', ' ')
        if (base.isEmpty()) return "relicrat-download"
        if (base.length <= MAX_LENGTH) return base
        val extension = base.substringAfterLast('.', "").takeIf { it.length in 1..10 }?.let { ".$it" }.orEmpty()
        return base.take(MAX_LENGTH - extension.length) + extension
    }

    fun mimeType(type: String?): String =
        type.orEmpty().substringBefore(';').trim().lowercase()
            .takeIf { Regex("[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*").matches(it) } ?: "application/octet-stream"
}
