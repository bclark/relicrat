package net.digitalbc.relicrat

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts

/** The camera app gets access to this one file. Android 18 stops granting it automatically. */
class TakePhoto : ActivityResultContracts.TakePicture() {
    override fun createIntent(context: Context, input: Uri): Intent = super.createIntent(context, input).apply {
        clipData = ClipData.newRawUri(null, input)
        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
}

/** Asks for one or more files. An empty list means the owner cancelled. */
class ChooseFiles : ActivityResultContract<ChooseFiles.Request, List<Uri>>() {
    class Request(val imageTypes: List<String>, val multiple: Boolean)

    override fun createIntent(context: Context, input: Request): Intent =
        Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).apply {
            // File apps label CSV and JSON files in many ways, so only images are filtered. The site checks the rest.
            type = if (input.imageTypes.isEmpty()) "*/*" else "image/*"
            if (input.imageTypes.isNotEmpty()) putExtra(Intent.EXTRA_MIME_TYPES, input.imageTypes.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, input.multiple)
        }

    override fun parseResult(resultCode: Int, intent: Intent?): List<Uri> {
        val several = intent?.clipData?.let { clip -> List(clip.itemCount) { clip.getItemAt(it).uri } }.orEmpty()
        return several.ifEmpty { listOfNotNull(intent?.data) }.filterNotNull()
    }
}

/** The system save dialog. */
class SaveFile : ActivityResultContract<Downloads.Offer, Uri?>() {
    override fun createIntent(context: Context, input: Downloads.Offer): Intent =
        Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(input.type).putExtra(Intent.EXTRA_TITLE, input.name)

    override fun parseResult(resultCode: Int, intent: Intent?): Uri? = intent?.data
}
