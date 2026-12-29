package com.example.veriskyc

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Calls your own server. It holds the decision; the phone only collects. */
object KycServer {
    suspend fun post(path: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val http = URL(BuildConfig.KYC_SERVER + path).openConnection() as HttpURLConnection
        try {
            http.requestMethod = "POST"
            http.connectTimeout = 10_000
            http.readTimeout = 60_000
            http.doOutput = true
            http.setRequestProperty("Content-Type", "application/json")
            http.outputStream.use { it.write(body.toString().toByteArray()) }
            if (http.responseCode != 200) throw IOException("HTTP ${http.responseCode}")
            JSONObject(http.inputStream.bufferedReader().use { it.readText() })
        } finally {
            http.disconnect()
        }
    }
}
