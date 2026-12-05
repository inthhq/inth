import Foundation

// MARK: - Declared consent categories

/// The categories the choice controls offer, as the web kernel derives them in
/// `packages/sdk/core/src/kernel/session-kernel.ts` (`baseChoicePurposes`): those
/// the app declares in ``CoreConfig/consentCategories``, those of its
/// ``CoreConfig/codeVendors``, and those its integrations register. Nothing declared or registered offers `necessary` alone. A category
/// used at runtime that is neither gets a debug-build warning
/// (`warnUndeclaredRuntimeCategories`).
extension ConsentCore {
    /// Declare categories the app uses at runtime, so the choice controls offer them.
    ///
    /// The vendor integrations in `InthApple` call this for the categories they bind
    /// before they subscribe, as the web counts a loaded script's category. Call it
    /// yourself for an SDK you gate by hand, before the first prompt shows. A category
    /// registered after the prompt is built updates the controls of the next prompt.
    /// `necessary` is always offered and needs no declaration.
    ///
    /// - Parameter categories: Categories to add to the declared ones.
    public func registerConsentCategories(_ categories: [ConsentCategory]) {
        // One registration at a time from the union to the session, so an older list
        // cannot land after a newer one. Recursive: an observer the session notifies may
        // register again on the same thread.
        categoryRegistrationLock.lock()
        defer { categoryRegistrationLock.unlock() }
        let update: (session: ConsentSession, purposes: [Policy.Purpose])? = lock.withLock {
            let before = registeredConsentCategories
            registeredConsentCategories.formUnion(categories.filter { $0 != .necessary })
            guard registeredConsentCategories != before, let session = activeSession else { return nil }
            return (session, declaredChoicePurposesLocked())
        }
        if let update {
            choicePurposesWillApply?()
            update.session.setChoicePurposes(update.purposes)
        }
    }

    /// `necessary`, the configured, code-vendor and registered categories, as policy
    /// purposes. Callers hold `lock`.
    func declaredChoicePurposesLocked() -> [Policy.Purpose] {
        declaredCategoriesLocked().map(\.policyPurpose)
    }

    /// `necessary`, the configured categories, the categories of the vendors declared in
    /// ``CoreConfig/codeVendors`` (web's `declaredVendorCategories()`) and the registered
    /// ones. A vendor whose id is not a service id gets no switch and declares nothing.
    /// Callers hold `lock`.
    private func declaredCategoriesLocked() -> Set<ConsentCategory> {
        let vendorCategories = (config?.codeVendors ?? [])
            .filter { ConsentSession.isServiceId($0.id) }
            .map(\.category)
        return Set([.necessary] + (config?.consentCategories ?? []) + vendorCategories)
            .union(registeredConsentCategories)
    }

    /// Warn once, in a debug build, when app code uses a category that is not declared
    /// and the policy offers only declared categories. Before a policy resolves, the
    /// category waits until one does.
    func noteRuntimeCategory(_ category: ConsentCategory) {
        guard category != .necessary, InthBuild.isDebug else { return }
        let message: String? = lock.withLock {
            guard !undeclaredCategoryWarnings.contains(category),
                  !declaredCategoriesLocked().contains(category)
            else { return nil }
            guard let policy = activeSession?.currentView?.policy else {
                pendingRuntimeCategories.insert(category)
                return nil
            }
            return undeclaredCategoryWarningLocked(category, policy: policy)
        }
        if let message { developmentWarning(message) }
    }

    /// Warn about the categories used before a policy resolved, once one has.
    func flushPendingRuntimeCategoryWarnings() {
        let messages: [String] = lock.withLock {
            guard !pendingRuntimeCategories.isEmpty,
                  let policy = activeSession?.currentView?.policy
            else { return [] }
            let queued = ConsentCategory.allCases.filter { pendingRuntimeCategories.contains($0) }
            pendingRuntimeCategories.removeAll()
            let declared = declaredCategoriesLocked()
            return queued.compactMap { category in
                guard !declared.contains(category), !undeclaredCategoryWarnings.contains(category) else { return nil }
                return undeclaredCategoryWarningLocked(category, policy: policy)
            }
        }
        for message in messages { developmentWarning(message) }
    }

    /// The warning for `category`, or `nil` when the policy does not narrow its
    /// controls to the declared categories. Callers hold `lock`.
    private func undeclaredCategoryWarningLocked(
        _ category: ConsentCategory,
        policy: Policy.ResolvedPolicy
    ) -> String? {
        let categoryOnly = policy.operations.allSatisfy { $0.key.hasPrefix("purpose:") }
            && !(policy.adapters?.contains { $0.kind == .iabTCF } ?? false)
        guard categoryOnly else { return nil }
        undeclaredCategoryWarnings.insert(category)
        return "[inth] \"\(category.rawValue)\" is used at runtime but not declared in consentCategories "
            + "or by an integration; add it to consentCategories or call registerConsentCategories "
            + "so visitors can grant consent."
    }
}
