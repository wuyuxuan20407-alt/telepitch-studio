// One image on stdin. Return bounding boxes so the reviewer can check each line.
import Foundation
import Vision

let bytes = FileHandle.standardInput.readDataToEndOfFile()
let request = VNRecognizeTextRequest()
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(data: bytes).perform([request])
let rows = (request.results ?? []).compactMap { observation -> [String: Any]? in
    guard let best = observation.topCandidates(1).first else { return nil }
    let rect = observation.boundingBox
    return ["text": best.string, "x": rect.minX, "y": 1-rect.midY, "h": rect.height, "score": best.confidence]
}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: rows))
