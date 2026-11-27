# Sanket Weeks 2–4 execution plan

The approved design is in [forecast-to-working-capital-design.md](2026-11-19-forecast-to-working-capital-design.md). Use the existing workspace branches and report every verification result. Each implementation step starts with a regression or contract test.

| Task | First check | Completion check |
| --- | --- | --- |
| 1. Prepare point-in-time demand and covariates for Week 2 | A later publication is invisible at an earlier origin | Training rows and planned covariates match the cutoff |
| 2. Fit the residual and conformal layers | Fit, calibration and evaluation windows overlap in a rejected fixture | Ordered quantiles, explicit calibration status and coverage on the later evaluation window |
| 3. Connect the router and artifact to forecast serving | A missing or invalid tenant artifact cannot supply predictions | Verified artifact supplies the standard forecast, and explicit zero-shot requests keep their evidence |
| 4. Add inventory planning math for Week 3 | A fixture exposes missing lead-time variance and conflicting MOQ and shelf life | Verify hand-calculated safety stock, reorder points, and suggested quantities |
| 5. Connect planning to live decisions and PO review | A valid quantile band lacks the required inventory explanation | Verify the refreshed decision, alert and suggested draft fields |
| 6. Add audit replay and the bounded CSV contract | A fixture exposes inconsistent SKU metadata or an unmatched forecast window | Verify opening stock parity, stock receipts, baseline orders, and simulated finance calculations |
| 7. Connect the private audit forecast service and authenticated upload | An unscoped or invalid upload cannot run the forecast | Verify the upload, private forecast data contract, and scoped response |
| 8. Add audit upload and results to ROI | The page lacks an actionable upload and accessible result | Verify mobile layout, data errors, and summary units in the existing route |
| 9. Close the work with a real checkpoint run and tests | Compare each deliverable to the design and the previous Week 1 evidence | Run the ML, backend and frontend checks and record coverage, simulated cost, and deployment prerequisites |
