package com.example.veriskyc

import android.os.Bundle
import android.util.Base64
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.veris.scan.sdk.ScanConfig
import com.veris.scan.sdk.ScanCountry
import com.veris.scan.sdk.ScanFailure
import com.veris.scan.sdk.ScanFailureReason
import com.veris.scan.sdk.ScanResult
import com.veris.scan.sdk.VerisScan
import com.veris.sdk.VerisCapture
import com.veris.sdk.VerisConfig
import com.veris.sdk.VerisInitResult
import com.veris.sdk.VerisResult
import com.veris.sdk.VerisSessionConfig
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.IOException

/** Scan the ID, take a live selfie, then let your server decide: approved, review or rejected. */
class MainActivity : AppCompatActivity() {
    private lateinit var message: TextView
    private lateinit var button: Button

    // In your app keep these in a ViewModel, so that Android closing the screen in the background does not lose them.
    private var session = JSONObject()
    private var scan: ScanResult? = null

    // Must be a field: Android wants it registered before the screen starts.
    private val captureLauncher = VerisCapture.registerForResult(this) { result ->
        when (result) {
            is VerisResult.Success -> finishKyc(result)
            is VerisResult.Failure -> stop(result.humanReadableReason)
            is VerisResult.Cancelled -> stop(START)
            else -> stop(UNAVAILABLE)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        message = TextView(this).apply { text = START; textSize = 17f; gravity = Gravity.CENTER }
        button = Button(this).apply { text = "Verify me"; setOnClickListener { startKyc() } }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(64, 64, 64, 64)
            addView(message)
            addView(button)
        })
        VerisScan.init(this, licenseKey = BuildConfig.VERIS_KEY)
    }

    private fun startKyc() {
        button.isEnabled = false
        lifecycleScope.launch {
            try {
                session = KycServer.post("/kyc/start", JSONObject())
                scanId()
            } catch (e: IOException) {
                stop(OFFLINE)
            }
        }
    }

    // 1. Read the ID. The country list is yours to choose.
    private fun scanId() {
        val config = ScanConfig(
            countries = listOf(ScanCountry("NG"), ScanCountry("ZA"), ScanCountry("KE"), ScanCountry("UG")),
            sessionNonce = session.getString("scan_nonce"),
        )
        VerisScan.startGuidedScan(this, config) { response ->
            when (response) {
                is ScanResult ->
                    if (response.faceImageBase64 == null || response.signedPayload == null) {
                        stop("We could not read the photo on that ID. Please try again.")
                    } else {
                        scan = response
                        takeSelfie()
                    }
                is ScanFailure -> stop(if (response.reason == ScanFailureReason.CANCELLED) START else response.userMessage)
            }
        }
    }

    // 2. Take a live selfie.
    private fun takeSelfie() {
        val config = VerisConfig(licenseKey = BuildConfig.VERIS_KEY, initNonce = session.getString("init_nonce"))
        VerisCapture.init(this, config) { ready ->
            runOnUiThread {
                if (ready is VerisInitResult.Ready || ready is VerisInitResult.GracePeriod) {
                    VerisCapture.startCapture(captureLauncher, VerisSessionConfig(nonce = session.getString("capture_nonce")))
                } else {
                    stop(UNAVAILABLE)
                }
            }
        }
    }

    // 3. Your server checks both results and matches the two faces.
    private fun finishKyc(selfie: VerisResult.Success) {
        val id = scan ?: return stop("Please start again.")
        lifecycleScope.launch {
            val body = JSONObject()
                .put("session_id", session.getString("session_id"))
                .put("scan_result", id.signedPayload)
                .put("id_photo", id.faceImageBase64)
                .put("capture_result", selfie.signedResult)
                .put("selfie", Base64.encodeToString(selfie.faceImage, Base64.NO_WRAP))
            val answer = try {
                KycServer.post("/kyc/finish", body).getString("decision")
            } catch (e: IOException) {
                return@launch stop(OFFLINE)
            }
            stop(
                when (answer) {
                    "approved" -> "You are verified."
                    "review" -> "Thank you. We will look at this and get back to you."
                    else -> "We could not verify you. Please try again."
                },
            )
        }
    }

    private fun stop(text: String) {
        message.text = text
        button.isEnabled = true
        scan = null
    }

    private companion object {
        const val START = "You need your ID and a well-lit place."
        const val OFFLINE = "Something went wrong. Check your connection and try again."
        const val UNAVAILABLE = "The selfie check is not available right now."
    }
}
