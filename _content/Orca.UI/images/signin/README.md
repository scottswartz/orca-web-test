# Sign-in provider marks

The Log In dialog shows each provider's mark from this folder, on the left of its Log in with ... button.
A file keeps the name it downloaded with; LogonDialog.razor.cs (ProviderMarkFiles) says which file is whose:

- Facebook: Facebook_Logo_Primary.png (in place)
- Google: google.svg until listed in ProviderMarkFiles
- Apple: apple.svg until listed in ProviderMarkFiles

Use each provider's official asset, unchanged, from its brand guidelines:

- Google: Sign in with Google branding guidelines (developers.google.com/identity/branding-guidelines)
- Apple: Sign in with Apple, Human Interface Guidelines (developer.apple.com/design/human-interface-guidelines/sign-in-with-apple)
- Facebook: Meta brand resources (about.meta.com/brand/resources/facebook/logo)

Until a file is here its slot stays empty; the button still works.
