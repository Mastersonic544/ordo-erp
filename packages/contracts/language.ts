export type Language = 'en'|'fr';
const storageKey = 'ordo-language';
let selected:Language = typeof localStorage!=='undefined'&&localStorage.getItem(storageKey)==='fr'?'fr':'en';
const listeners=new Set<()=>void>();

export const language=()=>selected;
export function subscribeLanguage(listener:()=>void) {
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export function setLanguage(next:Language) {
  selected=next;
  localStorage.setItem(storageKey,next);
  document.documentElement.lang=next;
  listeners.forEach(listener=>listener());
}

const french:Record<string,string>=Object.fromEntries(`
Language|Langue
Today|Aujourd’hui
Yesterday|Hier
Key metrics|Indicateurs clés
Cash collected|Espèces encaissées
Gross profit|Marge brute
Selling price (TTC)|Prix de vente TTC
TVA rate|Taux de TVA
TVA unconfigured|TVA non renseignée
Choose a TVA rate.|Choisissez un taux de TVA.
No TVA|Sans TVA
Custom|Personnalisé
Custom TVA rate (%)|Taux de TVA personnalisé (%)
Enter a TVA rate between 0 and 100%.|Saisissez un taux de TVA entre 0 et 100 %.
Enter the price the customer pays, with any TVA already included.|Saisissez le prix payé par le client, TVA comprise si applicable.
Exclude only the supplier TVA your business can recover.|Déduisez uniquement la TVA fournisseur récupérable.
Subtotal (HT)|Sous-total HT
Total (TTC)|Total TTC
Sales accounting|Comptabilité des ventes
Period|Période
Date|Date
Sales TVA|TVA sur les ventes
Waiting for sales data…|En attente des données de vente…
All sales (TTC)|Total des ventes TTC
Tax-coded sales (HT)|Ventes avec taux renseigné, HT
Recorded sales TVA|TVA sur les ventes enregistrée
Sales lines without a TVA rate|Lignes de vente sans taux de TVA
Export sales CSV|Exporter les ventes en CSV
Sales report only. Supplier TVA, expenses and filings are outside this report.|Ce rapport couvre les ventes. La TVA fournisseur, les charges et les déclarations fiscales sont exclues.
Missing item costs|Coûts d’articles manquants
receipt missing costs|reçu sans coûts renseignés
receipts missing costs|reçus sans coûts renseignés
Purchases by hour|Achats par heure
Purchases by day|Achats par jour
Busiest day|Jour de pointe
Daily|Jour
Monthly|Mois
Period|Période
Sales month|Mois de vente
Choose date|Choisir la date
Select|Sélectionner
No purchases for this month.|Aucun achat ce mois-ci.
Busiest hour|Heure de pointe
No purchases for this date.|Aucun achat à cette date.
Overview|Vue d’ensemble
Sales|Ventes
Stock|Stock
Stores|Magasins
Settings|Paramètres
More|Paramètres
Business|Entreprise
Business ID|Identifiant de l’entreprise
Gift shop workspace|Espace de gestion du magasin
Owner workspace|Espace propriétaire
Email|Adresse e-mail
Password|Mot de passe
Sign in|Se connecter
Sign out|Se déconnecter
Open workspace|Ouvrir l’espace
Reset password|Réinitialiser le mot de passe
Loading workspace…|Chargement de l’espace de travail…
Live|En ligne
Connecting|Connexion
Local|Local
Selling at|Point de vente
Today’s sales|Ventes du jour
Sales total|Total des ventes
Sales by store|Ventes par magasin
Sales date|Date de vente
Sales totals are unavailable.|Les totaux des ventes sont indisponibles.
Totals are unavailable.|Les totaux sont indisponibles.
Sales totals include purchases on account.|Les totaux incluent les ventes à crédit.
Main store low stock|Stock faible au magasin principal
Recent sales|Ventes récentes
No sales to show.|Aucune vente à afficher.
Back|Retour
Stock at|Stock du magasin
Add item|Ajouter un article
Edit item|Modifier l’article
Availability|Disponibilité
Active items|Articles actifs
Archived items|Articles archivés
Low or out of stock|Stock faible ou épuisé
All items|Tous les articles
Loading store stock…|Chargement du stock…
No products to show.|Aucun article à afficher.
Search by name or barcode|Rechercher par nom ou code-barres
Active|Actif
Archived|Archivé
No stock record|Aucun stock enregistré
In stock|En stock
Out|Épuisé
Low stock|Stock faible
On hand|En stock
On-hand quantity|Quantité en stock
Opening quantity|Quantité initiale
Low-stock threshold|Seuil de stock faible
Purchase price per unit|Prix d’achat unitaire
New purchase price per unit|Nouveau prix d’achat unitaire
Not recorded|Non renseigné
Profit unavailable for sales without recorded unit costs.|Marge indisponible pour les ventes sans coût unitaire enregistré.
gross profit after stock costs|de marge brute après coût des articles
Adjust stock|Ajuster le stock
Set opening stock|Saisir le stock initial
Archive item|Archiver l’article
Restore item|Restaurer l’article
Item archived.|Article archivé.
Item restored.|Article restauré.
Stock saved.|Stock enregistré.
Save stock|Enregistrer le stock
Reason|Motif
Cancel|Annuler
Recent adjustments|Ajustements récents
No stock adjustments yet.|Aucun ajustement de stock.
Stock changed. Cancel and reopen the adjustment.|Le stock a changé. Annulez puis rouvrez l’ajustement.
Stock changed. Reopen the item and try again.|Le stock a changé. Rouvrez l’article et réessayez.
Enter a valid whole quantity and threshold.|Saisissez des nombres entiers valides pour la quantité et le seuil.
Enter a reason for the adjustment.|Saisissez le motif de l’ajustement.
Enter a unit cost within range.|Saisissez un coût unitaire dans la plage autorisée.
The item changed. Try again.|L’article a changé. Réessayez.
Print receipt|Imprimer le reçu
Receipt|Reçu
Receipts|Reçus
All receipts|Tous les reçus
No receipts yet.|Aucun reçu pour le moment.
Inbox|Boîte de réception
All|Tout
Unread|Non lu
Updates while ORDO is open.|Mises à jour pendant l’utilisation d’ORDO.
No activity in this view.|Aucune activité dans cette vue.
Store|Magasin
Currency|Devise
Timezone|Fuseau horaire
Role|Rôle
Owner|Propriétaire
Account|Compte
Notifications|Notifications
Show sales in inbox|Afficher les ventes dans la boîte de réception
Mute sales in inbox|Masquer les ventes dans la boîte de réception
Stock alerts remain visible.|Les alertes de stock restent visibles.
Phone stock alerts|Alertes de stock sur le téléphone
Show a system notification when a new low-stock event arrives while ORDO is open.|Afficher une notification lorsqu’une nouvelle alerte de stock arrive pendant l’utilisation d’ORDO.
Send test notification|Envoyer une notification de test
Allow notifications in your device settings.|Autorisez les notifications dans les paramètres de votre appareil.
Enable stock notifications|Activer les alertes de stock
Enter the barcode manually on this browser.|Saisissez le code-barres manuellement dans ce navigateur.
Scan barcode|Scanner un code-barres
Close scanner|Fermer le scanner
Stores and staff|Magasins et équipe
Add store|Ajouter un magasin
Store name|Nom du magasin
Store added.|Magasin ajouté.
Enter the store name.|Saisissez le nom du magasin.
Add cashier|Ajouter un caissier
Cashier access|Accès des caissiers
Worker access|Accès des employés
Worker details|Détails de l’employé
Worker name|Nom de l’employé
Save worker|Enregistrer l’employé
Worker sign-in|Identifiants de l’employé
Add worker|Ajouter un employé
No workers yet.|Aucun employé pour le moment.
Assigned tasks|Tâches attribuées
Complete sales and take payments|Finaliser les ventes et encaisser
Create and access devis|Créer et consulter les devis
Print receipt after sale|Imprimer le reçu après la vente
Enable Advanced mode to view customers.|Activez le mode avancé pour voir les clients.
Loading history…|Chargement de l’historique…
History could not be loaded.|Impossible de charger l’historique.
Business and receipts|Entreprise et reçus
Business name|Nom de l’entreprise
Receipt logo|Logo du reçu
Receipt picture|Image du reçu
Remove picture|Retirer l’image
Receipt paper|Papier du reçu
Standard paper|Papier standard
Advanced mode|Mode avancé
Save settings|Enregistrer les paramètres
Business settings saved.|Paramètres enregistrés.
Supplier name|Nom du fournisseur
Customer name (required)|Nom du client (obligatoire)
Customer name (optional)|Nom du client (facultatif)
Phone (optional)|Téléphone (facultatif)
Matching customers|Clients correspondants
Amount paid or proposed deposit|Montant payé ou acompte proposé
Create quote|Créer un devis
Quotes|Devis
Quote|Devis
All quotes|Tous les devis
Proposed deposit|Acompte proposé
Quote only. No payment recorded.|Devis uniquement. Aucun paiement enregistré.
Save PDF|Enregistrer le PDF
Share quote|Partager le devis
Send by email|Envoyer par e-mail
Quote copied.|Devis copié.
No quotes yet.|Aucun devis pour le moment.
Partially paid|Payé en partie
Amount paid|Montant payé
Balance due|Solde restant
Record remaining balance|Encaisser le solde restant
Customers|Clients
Add customer|Ajouter un client
All customers|Tous les clients
Customer profile|Profil client
Customer name|Nom du client
Phone|Téléphone
Address|Adresse
Notes|Notes
Customer saved.|Client enregistré.
Save customer|Enregistrer le client
Loading customer…|Chargement du client…
Customer receipts|Reçus du client
Customer sales|Ventes aux clients
Customer payment split|Répartition des paiements clients
Outstanding balances|Soldes impayés
No outstanding balances.|Aucun solde impayé.
Search customers|Rechercher un client
That customer name is already in use. Add a distinguishing name or number.|Ce nom de client est déjà utilisé. Ajoutez un autre nom ou un numéro distinctif.
Cashier details|Détails du caissier
Cashier name|Nom du caissier
Save cashier|Enregistrer le caissier
Cashier unavailable.|Caissier indisponible.
Loading cashier…|Chargement du caissier…
Enter the cashier name.|Saisissez le nom du caissier.
Cashier details updated.|Détails du caissier mis à jour.
Cashier sign-in|Identifiants du caissier
New email|Nouvelle adresse e-mail
New password|Nouveau mot de passe
Update sign-in|Mettre à jour les identifiants
Enter a new email or password.|Saisissez une nouvelle adresse e-mail ou un nouveau mot de passe.
Cashier sign-in details updated.|Identifiants du caissier mis à jour.
Store sales|Ventes du magasin
Top sales day|Meilleur jour de vente
Top sales hour|Meilleure heure de vente
No cashiers yet.|Aucun caissier pour le moment.
Register ID|Identifiant de la caisse
Initial password|Mot de passe initial
Disable access|Désactiver l’accès
Restore access|Rétablir l’accès
Disabled|Désactivé
Item name|Nom de l’article
Enter the purchase price per unit.|Saisissez le prix d’achat unitaire.
Incomplete|Incomplet
Barcode|Code-barres
Category|Catégorie
Selling price|Prix de vente
Active item (uncheck to archive)|Article actif (décochez pour archiver)
Save item|Enregistrer l’article
Item updated.|Article mis à jour.
Item added.|Article ajouté.
Cart|Panier
Checkout|Encaissement
Items|Articles
Search catalog|Rechercher dans le catalogue
All categories|Toutes les catégories
Out of stock|Rupture de stock
All in cart|Tout est dans le panier
Add to cart|Ajouter au panier
Unavailable|Indisponible
Loading items…|Chargement des articles…
No matching items.|Aucun article correspondant.
Cart limit reached. Remove a line to add a different item.|Limite du panier atteinte. Retirez une ligne pour ajouter un autre article.
Choose an item from the list or scan its barcode.|Choisissez un article dans la liste ou scannez son code-barres.
Remove|Retirer
Payment|Paiement
Total|Total
Payment method|Mode de paiement
Cash|Espèces
On account|À crédit
Cash received|Espèces reçues
Change|Monnaie à rendre
Retry checkout|Réessayer l’encaissement
Finalize sale|Valider la vente
Open receipt|Ouvrir le reçu
Record cash payment|Enregistrer le paiement en espèces
Item details|Détails de l’article
Pricing and TVA|Prix et TVA
Opening stock|Stock initial
Advanced and notifications|Mode avancé et notifications
Manufacturing|Fabrication
Stock sections|Sections du stock
Workers|Personnel
Worker role|Fonction
Manager|Responsable
Manufacturer|Opérateur de fabrication
Post production at assigned store|Enregistrer la production du magasin affecté
Manage suppliers|Gérer les fournisseurs
Supplier directory|Répertoire des fournisseurs
Search suppliers|Rechercher des fournisseurs
No suppliers yet.|Aucun fournisseur.
Add supplier|Ajouter un fournisseur
Save supplier|Enregistrer le fournisseur
Archive supplier|Archiver le fournisseur
Restore supplier|Réactiver le fournisseur
Supplier details|Coordonnées du fournisseur
Store directory|Répertoire des magasins
Waste per operation|Pertes par opération
Waste rate|Taux de pertes
Runs to review|Lots à contrôler
Cost-weighted waste. Review starts at|Pertes pondérées par le coût. Seuil de contrôle
Typical|Médiane
Review|À contrôler
Pieces|Pièces
Rolls|Rouleaux
Boxes|Boîtes
Bags|Sacs
Custom unit|Unité personnalisée
Custom unit name|Nom de l’unité personnalisée
Open menu|Ouvrir le menu
Close menu|Fermer le menu
Workspace menu|Menu de l’espace de travail
Convert to receipt|Transformer en reçu
Converted to a receipt.|Transformé en reçu.
Confirm and open receipt|Confirmer et ouvrir le reçu
Enter the amount actually received. Confirming deducts the items from stock.|Indiquez le montant réellement encaissé. La confirmation déduit les articles du stock.
Manufacture|Fabriquer
Add|Ajouter
Low-stock alerts|Alertes de stock bas
Important activity|Activité importante
Overdue customer balances|Soldes clients en retard
Overdue customer balance|Solde client en retard
Morning summary|Résumé du matin
Sales in inbox|Ventes dans la boîte de réception
Device notifications|Notifications de l’appareil
Receive raw material|Réception de matières premières
Material|Matière
Raw material|Matière première
New material|Nouvelle matière
Choose a material|Choisir une matière
Quantity (pieces)|Qté (pièces)
Quantity (rolls)|Qté (rouleaux)
rolls|rouleaux
Quantity received|Quantité reçue
Materials used|Matières utilisées
Quantity withdrawn|Quantité prélevée
Scrap|Rebuts
Add material|Ajouter une matière
Finished stock|Stock des produits finis
Finished item|Produit fini
No finished item|Aucun produit fini
Sellable output (Qté)|Production vendable (qté)
Create a finished item|Créer un produit fini
New finished item|Nouveau produit fini
Finished items added to stock.|Produits finis ajoutés au stock.
Raw material added.|Matière première ajoutée.
Scrapped production recorded.|Lot mis au rebut enregistré.
Enable Advanced mode and Manufacturing in Settings.|Activez le mode avancé et la fabrication dans les paramètres.
Scrap or production notes|Notes sur les rebuts ou la production
Add to stock|Ajouter au stock
Operations|Opérations
Operation|Opération
Sellable units|Unités vendables
Waste|Déchets
Waste cost|Coût des déchets
Waste by material|Déchets par matière
No waste in this period.|Aucun déchet sur cette période.
No materials in this store.|Aucune matière dans ce magasin.
All dates|Toutes les dates
units|unités
Production log|Journal de production
No production in this period.|Aucune production sur cette période.
Scrapped run|Lot mis au rebut
Withdrawn|Prélevé
Raw materials|Matières premières
Material received|Matière réceptionnée
Production completed|Production terminée
Finances|Finances
Add supplier bill|Ajouter une facture fournisseur
Sales billed|Ventes facturées
Payments collected|Règlements encaissés
Customers who owe you|Clients qui vous doivent
Late customer payments|Paiements clients en retard
Clock in|Pointer l’arrivée
Clock out|Pointer le départ
Break|Pause
Back to work|Reprendre
Hours and productivity|Heures et productivité
Hours worked|Heures travaillées
Break time|Temps de pause
Breaks|Pauses
break|pause
breaks|pauses
No break taken|Aucune pause
Forgot to clock out|Départ non pointé
Working|Au travail
On a break|En pause
per hour|par heure
7 days|7 jours
30 days|30 jours
Working hours could not be loaded.|Les heures de travail n’ont pas pu être chargées.
Off|Arrêt
On|Marche
Line|Ligne
Suppliers|Fournisseurs
Supplier records could not be loaded.|Les fournisseurs n’ont pas pu être chargés.
Invoice details saved.|Informations de facturation enregistrées.
Send password reset|Envoyer la réinitialisation
Sale|Vente
Stock adjustment|Ajustement de stock
History|Historique
From|Du
To|Au
Activity|Activité
Delete|Supprimer
Dismiss|Ignorer
None|Aucun
Status|Statut
Updated|Mis à jour
Phone notifications|Notifications du téléphone
Turn off background alerts|Désactiver les alertes en arrière-plan
Enable background alerts|Activer les alertes en arrière-plan
Unit|Unité
Day|Jour
Recorded by|Enregistré par
Register|Caisse
Matricule fiscal (MF)|Matricule fiscal (MF)
Camera unavailable. Enter the barcode manually.|Caméra indisponible. Saisissez le code-barres.
Item added|Article ajouté
Item edited|Article modifié
Item archived|Article archivé
Item restored|Article restauré
Store added|Magasin ajouté
Cashier added|Employé ajouté
Cashier details updated|Fiche employé modifiée
Cashier access disabled|Accès employé désactivé
Cashier access restored|Accès employé rétabli
Cashier sign-in updated|Connexion employé modifiée
Customer added|Client ajouté
Customer edited|Client modifié
Business settings updated|Paramètres de l’entreprise modifiés
Supplier added|Fournisseur ajouté
Supplier edited|Fournisseur modifié
Supplier archived|Fournisseur archivé
Supplier restored|Fournisseur restauré
The payment exceeds the current balance.|Le paiement dépasse le solde.
Available stock is below the requested quantity.|Le stock disponible est inférieur à la quantité demandée.
Enter the customer name for this credit sale.|Saisissez le nom du client pour cette vente à crédit.
Enter the customer name for an unpaid sale.|Saisissez le nom du client pour une vente impayée.
Cash received must cover the total.|Le montant reçu doit couvrir le total.
Enter a customer name.|Saisissez un nom de client.
Enter a valid customer name.|Saisissez un nom de client valide.
Wait for the customer list to load.|Attendez le chargement de la liste des clients.
Ask the owner to add this customer before checkout.|Demandez au propriétaire d’ajouter ce client.
Check the proposed deposit.|Vérifiez l’acompte proposé.
Enter the supplier name.|Saisissez le nom du fournisseur.
Enter an item name and a valid selling price.|Saisissez un nom d’article et un prix de vente valide.
Use 1 to 80 letters, digits, hyphens or underscores for the barcode.|Le code-barres accepte 1 à 80 lettres, chiffres, tirets ou soulignés.
The item changed. Reopen it and try again.|L’article a changé. Rouvrez-le et réessayez.
This account already belongs to this business.|Ce compte appartient déjà à cette entreprise.
Enter a supplier, reference and positive amount.|Saisissez un fournisseur, une référence et un montant positif.
Enter an amount within the outstanding bill balance.|Saisissez un montant dans la limite du solde.
Enter a quantity.|Saisissez une quantité.
Choose a PNG, JPEG or WebP under 10 MB.|Choisissez une image PNG, JPEG ou WebP de moins de 10 Mo.
Choose a PNG, JPEG or WebP image.|Choisissez une image PNG, JPEG ou WebP.
Choose an image under 10 MB.|Choisissez une image de moins de 10 Mo.
Choose a smaller receipt image.|Choisissez une image plus petite.
The image could not be read.|L’image n’a pas pu être lue.
The image could not be prepared.|L’image n’a pas pu être préparée.
Enter the business name.|Saisissez le nom de l’entreprise.
Enter a valid amount received.|Saisissez un montant reçu valide.
Price or product changed. Re-add the item.|Le prix ou l’article a changé. Ajoutez-le de nouveau.
Insufficient current stock.|Stock insuffisant.
Check cash received.|Vérifiez le montant reçu.
This receipt is already settled.|Ce reçu est déjà réglé.
Enter a valid payment amount.|Saisissez un montant de paiement valide.
Sign in to continue.|Connectez-vous pour continuer.
Select or create a customer for this sale.|Sélectionnez ou créez un client pour cette vente.
Select or create a customer for this quote.|Sélectionnez ou créez un client pour ce devis.
Check the items in this basket.|Vérifiez les articles du panier.
This sale has already been paid.|Cette vente est déjà payée.
Stock already matches those values.|Le stock correspond déjà à ces valeurs.
There is insufficient raw material.|Matière première insuffisante.
Choose a raw material.|Choisissez une matière première.
The customer changed. Reopen their profile.|Le client a changé. Rouvrez sa fiche.
That customer name may already be in use. Add a distinguishing name or number.|Ce nom de client existe peut-être déjà. Ajoutez un élément distinctif.
The operation was denied. Check your access and whether the record changed.|Opération refusée. Vérifiez votre accès et si l’élément a changé.
Connection lost. Reconnect and retry.|Connexion perdue. Reconnectez-vous et réessayez.
Add to cart|Ajouter au panier
All in cart|Tout dans le panier
Unavailable|Indisponible
Sale recorded|Vente enregistrée
items|articles
each|l’unité
Balances by customer|Soldes par client
Largest|Plus élevés
Oldest|Plus anciens
More figures|Plus de chiffres
Export CSV|Exporter en CSV
Print or save PDF|Imprimer ou enregistrer en PDF
Details|Détails
Worker|Employé
Missing price|Prix manquant
Hidden from Sales until fixed.|Masqué dans Ventes jusqu’à correction.
Still shown in Sales.|Toujours visible dans Ventes.
Open the menu|Ouvrir le menu
Close the menu|Réduire le menu
Sales screen|Écran de vente
Compact|Compact
Detailed|Détaillé
Photo|Photo
Name and price only. Fastest for scanning.|Nom et prix seulement. Le plus rapide pour scanner.
Reference, category and stock, no picture.|Référence, catégorie et stock, sans image.
Large pictures, for picking by eye.|Grandes images, pour choisir à l’œil.
A new version of ORDO is ready.|Une nouvelle version d’ORDO est prête.
Update now|Mettre à jour
Customers can owe money|Les clients peuvent payer plus tard
Off hides balances and refuses unpaid sales. Existing debts stay saved.|Désactivé : masque les soldes et refuse les ventes impayées. Les dettes existantes restent enregistrées.
Selling on credit is turned off. The payment must cover the total.|La vente à crédit est désactivée. Le paiement doit couvrir le total.
Receipt printing on this device|Impression des reçus sur cet appareil
Notifications on this device|Notifications sur cet appareil
Supplier payables|Dettes fournisseurs
Due date|Échéance
Save bill|Enregistrer la facture
Record supplier payment|Enregistrer un règlement fournisseur
Largest customer balances|Plus gros soldes clients
Oldest open customer balances|Soldes clients impayés les plus anciens
Buying frequency and sales|Fréquence d’achat et ventes
Customer directory|Annuaire des clients
Edit profile|Modifier le profil
No records in this period.|Aucune écriture sur cette période.
Clear day filter|Réinitialiser le filtre par jour
Invoice issuer details|Coordonnées de facturation
Save invoice details|Enregistrer les coordonnées
Monthly documents|Documents mensuels
Monthly invoice|Facture mensuelle
Monthly receipt|Relevé mensuel
Issue invoice|Émettre la facture
Share PDF|Partager le PDF
Edit payment|Modifier le paiement
Amount received|Montant reçu
Applied to balance|Imputé au solde
Save payment|Enregistrer le paiement
Receipt version|Version du reçu
Latest receipt|Dernier reçu
Original receipt|Reçu d’origine
Latest payment|Dernier règlement
Paid · Cash|Payé en espèces
Paid|Payé
Unpaid|Impayé
Amount|Montant
Item|Article
Qty|Qté
Unit price|Prix unitaire
Sales navigation|Navigation de la caisse
Register navigation|Navigation de la caisse
Workspace|Espace de travail
F2 Search · F4 Checkout|F2 Rechercher · F4 Encaisser
Showing the last data saved on this device. Selling still works; other changes need a connection.|Dernières données enregistrées sur cet appareil. La vente fonctionne toujours ; les autres modifications demandent une connexion.
The operation was denied. Check your access and whether the record changed.|Opération refusée. Vérifiez vos droits et si les données ont changé.
Connection lost. Reconnect and retry.|Connexion interrompue. Reconnectez-vous et réessayez.
Sign-in could not be completed. Check your email and password.|Connexion impossible. Vérifiez votre adresse e-mail et votre mot de passe.
The service could not complete the operation. Retry when connected.|Le service n’a pas pu terminer l’opération. Réessayez après reconnexion.
The operation could not be completed.|L’opération n’a pas pu aboutir.
Item discount|Remise sur la ligne
Basket discount|Remise sur le panier
Subtotal before basket discount|Sous-total avant remise sur le panier
Discount|Remise
Discount type|Type de remise
Percent|Pourcentage
Enter a discount between 0% and 100%.|Saisissez une remise comprise entre 0 % et 100 %.
Item discount exceeds the line amount.|La remise dépasse le montant de la ligne.
Basket discount exceeds the subtotal.|La remise sur le panier dépasse le sous-total.
Sales and receipts|Ventes et reçus
Module access|Accès aux modules
No modules have been assigned to this account.|Aucun module n’est attribué à ce compte.
Delivery|Livraison
Delivery worker|Livreur
New delivery|Nouvelle livraison
Delivery queue|Livraisons
My deliveries|Mes livraisons
Scheduled date|Date prévue
Linked receipt|Reçu associé
Select worker|Choisir un employé
Delivery address|Adresse de livraison
Assign delivery|Attribuer la livraison
Give a worker at this store access to Delivery before assigning a delivery.|Autorisez un employé de ce magasin à accéder au module Livraison avant de lui attribuer une livraison.
Deliveries could not be loaded.|Impossible de charger les livraisons.
Delivery workers could not be loaded.|Impossible de charger les livreurs.
No deliveries match these filters.|Aucune livraison ne correspond à ces filtres.
Loading deliveries…|Chargement des livraisons…
New delivery assigned|Nouvelle livraison attribuée
Open Delivery to see your assignment.|Ouvrez le module Livraison pour consulter cette livraison.
Enable delivery alerts|Activer les alertes de livraison
This delivery changed. Reload it before updating.|La livraison a été modifiée. Rechargez-la avant de la mettre à jour.
Pending|En attente
Out for delivery|En cours de livraison
Delivered|Livrée
Cancelled|Annulée
Start delivery|Démarrer la livraison
Mark delivered|Marquer comme livrée
Cancel delivery|Annuler la livraison
All statuses|Tous les statuts
Materials out of stock|Matières premières en rupture
Barcode|Code-barres
Barcode tools|Outils de code-barres
Scan barcode|Scanner un code-barres
Close scanner|Fermer le scanner
Enter or scan a barcode|Saisissez ou scannez un code-barres
Use 13 digits with a valid check digit|Utilisez 13 chiffres avec une clé de contrôle valide
Use uppercase letters, digits or hyphens|Utilisez des majuscules, des chiffres ou des tirets
Invalid barcode|Code-barres non valide
Missing name|Nom manquant
Missing supplier|Fournisseur manquant
Needs name or price · unavailable in Sales|Nom ou prix manquant · vente impossible
Every row needs its own reference. A reference already in stock is skipped. Missing name or selling price keeps an item out of Sales. Missing supplier shows a warning. Blank costs, TVA, counts and thresholds default to zero.|Chaque ligne doit avoir sa propre référence. Une référence déjà en stock est ignorée. Sans nom ou prix de vente, l’article est exclu des ventes. Un fournisseur manquant déclenche un avertissement. Les coûts, la TVA, les quantités et les seuils vides valent zéro.
Export stock CSV|Exporter le stock en CSV
Exporting…|Export en cours…
Export failed. Try again.|Échec de l’export. Réessayez.
Save PDF|Enregistrer le PDF
Print|Imprimer
Batch import|Import en lot
Download template|Télécharger le modèle
Load CSV|Charger un CSV
Fill in the template in Excel, keep the header unchanged, and save it as CSV UTF-8.|Remplissez le modèle dans Excel sans modifier l’en-tête, puis enregistrez-le au format CSV UTF-8.
Category and supplier are optional. Use 0 for items with no TVA.|La catégorie et le fournisseur sont facultatifs. Saisissez 0 pour les articles sans TVA.
Use a unit code: each, roll, kg, g, l, ml, m, box, bag, or custom. Supplier is optional. Fill custom_unit only for a custom unit.|Utilisez un code d’unité parmi each, roll, kg, g, l, ml, m, box, bag ou custom. Le fournisseur est facultatif. Renseignez custom_unit uniquement avec custom.
Fix the rows below in Excel and load the CSV again. No rows were imported.|Corrigez les lignes ci-dessous dans Excel, puis rechargez le CSV. Aucune ligne n’a été importée.
The header must match the ORDO template. Keep its column names and order.|L’en-tête doit correspondre au modèle ORDO. Conservez le nom et l’ordre des colonnes.
Save the file as CSV UTF-8 in Excel and load it again.|Enregistrez le fichier au format CSV UTF-8 dans Excel, puis chargez-le de nouveau.
Use the same number of columns as the template.|Gardez le même nombre de colonnes que dans le modèle.
Add at least one item below the header and load the file again.|Ajoutez au moins un article sous l’en-tête, puis chargez à nouveau le fichier.
rows ready to import|lignes prêtes à importer
Import rows|Importer les lignes
Rows processed|Lignes traitées
Rows added|Lignes ajoutées
Already imported|Déjà importées
Import stopped at line|Import arrêté à la ligne
Reload the same CSV to retry. Previously imported rows will be skipped.|Rechargez le même CSV pour réessayer. Les lignes déjà importées seront ignorées.
Bill format|Format de facture
Bill creation studio|Studio de création de facture
Open bill studio|Ouvrir le studio de facture
Default bill format|Format de facture par défaut
Small|Petit
Medium|Moyen
Large|Grand
Print label|Imprimer l’étiquette
Scanning… point the camera at a label.|Scan en cours… pointez la caméra vers une étiquette.
Label recognized. Ready for the next one.|Étiquette reconnue. Prêt pour la suivante.
Label not recognized. Keep scanning…|Étiquette non reconnue. Continuez le scan…
Design the printed bill for each format. Changes apply to new printouts immediately after saving.|Concevez la facture imprimée pour chaque format. Les modifications s’appliquent aux nouvelles impressions après l’enregistrement.
Elements|Éléments
Select an element to edit it. Drag elements on the bill to move them.|Sélectionnez un élément pour le modifier. Faites-le glisser sur la facture pour le déplacer.
Add element|Ajouter un élément
Template name|Nom du modèle
Reset to default|Réinitialiser par défaut
Save bill format|Enregistrer le format de facture
Bill format saved.|Format de facture enregistré.
Unsaved changes|Modifications non enregistrées
The receipt logo from Business settings is used automatically by the Logo element.|Le logo configuré dans les paramètres de l’entreprise est utilisé automatiquement par l’élément Logo.
Design settings|Paramètres de design
Element type|Type d’élément
Text|Texte
Tokens: {business} {store} {receipt} {date} {customer} {total} {paid} {register}|Variables : {business} {store} {receipt} {date} {customer} {total} {paid} {register}
X (mm)|X (mm)
Y (mm)|Y (mm)
Width (mm)|Largeur (mm)
Font size (pt)|Taille de police (pt)
Alignment|Alignement
Left|Gauche
Center|Centrer
Right|Droite
Element color|Couleur de l’élément
Bold|Gras
Visible|Visible
Hidden|Masqué
Use theme text color|Utiliser la couleur du thème
Duplicate|Dupliquer
Delete element|Supprimer l’élément
Theme|Thème
Accent color|Couleur d’accent
Text color|Couleur du texte
Background|Arrière-plan
Font|Police
Sans serif|Sans empattement
Serif|Empattement
Monospace|Monospace
Outer border|Bordure extérieure
Classic|Classique
Minimal|Minimal
Elegant|Élégant
Mono|Mono
Business name|Nom de l’entreprise
Store line|Ligne du magasin
Receipt reference|Référence du reçu
Customer|Client
Items table|Tableau des articles
Totals|Totaux
Payment details|Détails du paiement
Custom text|Texte personnalisé
Divider line|Ligne de séparation
Only owners and managers can edit bill formats.|Seuls les propriétaires et les responsables peuvent modifier les formats de facture.
Customize the printed bill layout, theme and elements for Small, Medium and Large formats.|Personnalisez la mise en page, le thème et les éléments de la facture pour les formats Petit, Moyen et Grand.
Saving…|Enregistrement…
Add image|Ajouter une image
Change image|Changer l’image
Remove image|Retirer l’image
Uploading image…|Téléversement de l’image…
Reference|Référence
Ref.|Réf.
Generated on save|Généré à l’enregistrement
Enter a reference of up to 120 characters.|Saisissez une référence de 120 caractères maximum.
This reference already belongs to another item.|Cette référence appartient déjà à un autre article.
Same name as another item|Même nom qu’un autre article
Danger zone|Zone de danger
Delete all stock|Supprimer tout le stock
Removes every item, quantity, barcode and reference in all stores. Sales, receipts, customers, finances, suppliers and raw materials stay. A CSV backup is downloaded first, without the item images.|Supprime tous les articles, quantités, codes-barres et références de tous les magasins. Les ventes, reçus, clients, finances, fournisseurs et matières premières sont conservés. Une sauvegarde CSV est d’abord téléchargée, sans les images des articles.
Nothing else will be deleted until you try again.|Rien d’autre ne sera supprimé tant que vous ne réessayez pas.
This cannot be undone. Type the business name to confirm:|Cette action est irréversible. Saisissez le nom de l’entreprise pour confirmer :
Saving a backup…|Sauvegarde en cours…
Deleting items|Suppression des articles
Stock deleted.|Stock supprimé.
Stock reset|Stock réinitialisé
Already in stock, skipped|Déjà en stock, ignorées
Barcode creation studio|Studio de création d’étiquettes
Open barcode studio|Ouvrir le studio d’étiquettes
Customize the printed barcode label layout, size, theme and elements. The default label is 40 mm × 30 mm and applies to every item.|Personnalisez la mise en page, la taille, le thème et les éléments des étiquettes code-barres. L’étiquette par défaut mesure 40 mm × 30 mm et s’applique à tous les articles.
Design the printed barcode label. Changes apply to every label immediately after saving.|Concevez l’étiquette code-barres imprimée. Les modifications s’appliquent à toutes les étiquettes après l’enregistrement.
Only owners and managers can edit barcode layouts.|Seuls les propriétaires et les responsables peuvent modifier la mise en page des codes-barres.
Select an element to edit it. Drag elements on the label to move them.|Sélectionnez un élément pour le modifier. Faites-le glisser sur l’étiquette pour le déplacer.
Label width (mm)|Largeur de l’étiquette (mm)
Label height (mm)|Hauteur de l’étiquette (mm)
Barcode height (mm)|Hauteur du code-barres (mm)
Barcode layout saved.|Mise en page du code-barres enregistrée.
Barcode layout could not be saved.|Impossible d’enregistrer la mise en page du code-barres.
Save barcode layout|Enregistrer la mise en page du code-barres
Click the pen on any barcode label to edit its layout. The default label size is 40 mm × 30 mm.|Cliquez sur le stylo d’une étiquette code-barres pour modifier sa mise en page. La taille par défaut est 40 mm × 30 mm.
Tokens: {name} {price} {code} {reference} {business} {store}|Variables : {name} {price} {code} {reference} {business} {store}
Cash back|Monnaie à rendre
Still to pay|Reste à payer
Weekly|Semaine
Week|Semaine
Weekly recap|Récapitulatif de la semaine
Card|Carte bancaire
Charge on the card|À débiter sur la carte
Start card payment|Lancer le paiement par carte
Waiting for the card|En attente de la carte
Type this amount on the terminal, then let the customer tap or insert the card.|Saisissez ce montant sur le TPE, puis le client présente ou insère sa carte.
Cash given by the customer (optional)|Espèces données par le client (facultatif)
Card accepted, finalize|Carte acceptée, finaliser
Drag|Glisser
Receipt printing|Impression des reçus
Saved for your account on this device.|Enregistré pour votre compte sur cet appareil.
All cashiers|Tous les caissiers
Cashier|Caissier
Sales by cashier|Ventes par caissier
Payments by method|Paiements par mode
Payments|Paiements
Best-selling items|Articles les plus vendus
Sales by hour|Ventes par heure
Sales by day|Ventes par jour
Sales by month|Ventes par mois
Collected|Encaissé
Average receipt|Reçu moyen
Items sold|Articles vendus
Discounts given|Remises accordées
TVA on sales|TVA sur les ventes
Paid to suppliers|Payé aux fournisseurs
Collected minus suppliers|Encaissé moins fournisseurs
Print recap|Imprimer le récapitulatif
Daily recap|Récapitulatif du jour
Monthly recap|Récapitulatif du mois
Full recap|Récapitulatif complet
Printed|Imprimé le
All stores|Tous les magasins
Month|Mois
This barcode already belongs to another item.|Ce code-barres appartient déjà à un autre article.
Logo height (mm)|Hauteur du logo (mm)
Select an element to change its text, position, size and style.|Sélectionnez un élément pour modifier son texte, sa position, sa taille et son style.
Edit barcode layout|Modifier la mise en page du code-barres
Price|Prix
Code numbers|Chiffres du code
Item reference|Référence de l’article
sales are only on this device. They stay here until you sign in again and sync. Sign out anyway?|ventes sont seulement sur cet appareil. Elles y restent jusqu’à votre prochaine connexion et synchronisation. Se déconnecter quand même ?
Connected. Sales are saved online.|Connecté. Les ventes sont enregistrées en ligne.
No connection. Sales are saved on this device.|Pas de connexion. Les ventes sont enregistrées sur cet appareil.
Some sales did not sync:|Certaines ventes ne sont pas synchronisées :
Sales synced:|Ventes synchronisées :
Use my own server|Utiliser mon propre serveur
Syncing sales|Synchronisation des ventes
Send the sales saved on this device|Envoyer les ventes enregistrées sur cet appareil
These sales are saved on this device. Sync them once you are back online.|Ces ventes sont enregistrées sur cet appareil. Synchronisez-les au retour de la connexion.
Sync|Synchroniser
Selling without a connection.|Vente sans connexion.
Sales are saved on this device. Press Sync once you are back online.|Les ventes sont enregistrées sur cet appareil. Appuyez sur Synchroniser au retour de la connexion.
Sale saved on this device|Vente enregistrée sur cet appareil
Not synced yet|Pas encore synchronisé
A new customer needs a connection. Choose a saved customer.|Un nouveau client demande une connexion. Choisissez un client enregistré.
This sale could not be saved on the device. Free some space and try again.|Cette vente n’a pas pu être enregistrée sur l’appareil. Libérez de l’espace et réessayez.
Sales that did not sync|Ventes non synchronisées
Sales waiting too long on this device|Ventes en attente depuis trop longtemps sur cet appareil
Sales waiting to sync|Ventes en attente de synchronisation
Stock below zero, count this item|Stock négatif, comptez cet article
Ask the owner to set a new password in Workers. The owner can use "Reset password" on the server computer.|Demandez au propriétaire de définir un nouveau mot de passe dans Employés. Le propriétaire peut utiliser « Reset password » sur l’ordinateur serveur.
Too many attempts. Wait 15 minutes and try again.|Trop de tentatives. Attendez 15 minutes et réessayez.
The database reached its daily limit. Sales are saved on this device; other changes must wait.|La base de données a atteint sa limite du jour. Les ventes sont enregistrées sur cet appareil ; les autres modifications doivent attendre.
`.trim().split('\n').map(line=>line.split('|')));
export const tr=(text:string)=>selected==='fr'?(french[text]??text):text;
