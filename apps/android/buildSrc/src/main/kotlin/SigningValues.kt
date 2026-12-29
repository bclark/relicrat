import java.io.File
import java.util.Properties

/** Release signing values. Not a data class, so no generated text can print a password. */
class SigningValues(
    val storeFile: File,
    val storePassword: String,
    val keyAlias: String,
    val keyPassword: String,
) {
    companion object {
        const val PROPERTIES_VARIABLE = "RELICRAT_SIGNING_PROPERTIES"

        /** Environment variable to the matching key in the properties file. */
        private val names = linkedMapOf(
            "RELICRAT_SIGNING_STORE_FILE" to "storeFile",
            "RELICRAT_SIGNING_STORE_PASSWORD" to "storePassword",
            "RELICRAT_SIGNING_KEY_ALIAS" to "keyAlias",
            "RELICRAT_SIGNING_KEY_PASSWORD" to "keyPassword",
        )

        /**
         * Returns null when nothing is supplied (an unsigned build). Anything incomplete is an
         * error. Messages name the missing settings and never include a value.
         */
        fun from(environment: Map<String, String>, repository: File): SigningValues? {
            val direct = names.keys.associateWith { environment[it].orEmpty() }
            val path = environment[PROPERTIES_VARIABLE].orEmpty()
            val values: Map<String, String>
            if (path.isNotBlank()) {
                require(direct.values.all { it.isBlank() }) {
                    "Supply release signing through $PROPERTIES_VARIABLE or the RELICRAT_SIGNING_* variables, not both."
                }
                val file = File(path)
                requireOutside(file, repository, PROPERTIES_VARIABLE)
                require(file.isFile) { "$PROPERTIES_VARIABLE does not point to a file." }
                val properties = Properties().apply { file.inputStream().use { load(it) } }
                values = names.values.associateWith { properties.getProperty(it).orEmpty() }
            } else {
                if (direct.values.all { it.isBlank() }) return null
                values = direct
            }
            val missing = values.filterValues { it.isBlank() }.keys
            require(missing.isEmpty()) { "Release signing is incomplete. Missing: ${missing.joinToString()}." }
            val (store, storePassword, alias, keyPassword) = values.values.toList()
            val storeFile = File(store)
            requireOutside(storeFile, repository, "The signing key store")
            require(storeFile.isFile) { "The signing key store file does not exist." }
            return SigningValues(storeFile, storePassword, alias, keyPassword)
        }

        private fun requireOutside(file: File, repository: File, what: String) {
            require(file.isAbsolute) { "$what must be an absolute path." }
            require(!file.canonicalFile.startsWith(repository.canonicalFile)) { "$what must be outside the repository." }
        }
    }
}
