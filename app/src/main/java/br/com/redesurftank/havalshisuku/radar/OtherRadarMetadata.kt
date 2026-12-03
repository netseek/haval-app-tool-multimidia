package br.com.redesurftank.havalshisuku.radar

/** Presentation/interpretation metadata for the one owner-imported Other slot, never its ID. */
data class OtherRadarMetadata(val name: String, val useDirection: Boolean = false) {
    init { require(isValidName(name)) { "Informe um nome de base com até $MAX_NAME_LENGTH caracteres, sem quebras de linha." } }

    companion object {
        const val MAX_NAME_LENGTH = 60
        const val DEFAULT_NAME = "Outros"
        const val LEGACY_NAME = "SCDB"

        fun isValidName(name: String): Boolean = name.trim().isNotEmpty() &&
            name.length <= MAX_NAME_LENGTH && name.none { Character.isISOControl(it) || it == '\u2028' || it == '\u2029' }

        fun create(name: String, useDirection: Boolean = false): OtherRadarMetadata =
            OtherRadarMetadata(name.trim(), useDirection)
    }
}
