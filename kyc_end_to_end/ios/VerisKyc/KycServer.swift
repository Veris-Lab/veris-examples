import Foundation

/// Calls your own server. It holds the decision; the phone only collects.
enum KycServer {
    struct Session: Decodable { let session_id, init_nonce, scan_nonce, capture_nonce: String }
    struct Answer: Decodable { let decision, reason: String }
    struct Proof: Encodable { let session_id, scan_result, id_photo, capture_result, selfie: String }
    private struct Empty: Encodable {}

    static func start() async throws -> Session { try await post("/kyc/start", Empty()) }
    static func finish(_ proof: Proof) async throws -> Answer { try await post("/kyc/finish", proof) }

    private static func post<Body: Encodable, Reply: Decodable>(_ path: String, _ body: Body) async throws -> Reply {
        var request = URLRequest(url: URL(string: Settings.server + path)!, timeoutInterval: 60)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(Reply.self, from: data)
    }
}
